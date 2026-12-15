/*
 * StremioK: a DTS Coherent Acoustics CORE decoder, mixed down to stereo or kept as 5.1, for the
 * TV's service.
 *
 * Derived from FFmpeg's DCA core decoder (libavcodec/dca_core.c, Copyright (C) 2016 foo86;
 * dcadsp.c, synth_filter.c, dcaadpcm.h, dcamath.h, dca.c), cut down to what the core needs:
 * the frame header, the primary audio coding header, the subframes (Huffman, block codes,
 * ADPCM, high-frequency VQ, joint intensity), the LFE channel, the 32-band QMF synthesis (float).
 * Out: a stereo mixdown, or 5.1 (dts_layout(6): L C R Ls Rs LFE, AC-3's order).
 * Left out: the XCH / XXCH / X96 / XBR core extensions, the DTS-HD substream (EXSS, XLL, LBR),
 * embedded downmix coefficients (a fixed mixdown is used), CRC checks. A DTS-HD MA / HRA
 * frame's core is decoded, its extension ignored.
 *
 * GNU Lesser General Public License 2.1 or later, as FFmpeg: see dts_common.h.
 */
#include "dts_common.h"

/* ---------------------------------------------------------------- libc bits (freestanding) */
void *memset(void *d, int c, unsigned long n) { uint8_t *p = (uint8_t *)d; while (n--) { *p++ = (uint8_t)c; } return d; }
void *memcpy(void *d, const void *s, unsigned long n) { uint8_t *p = (uint8_t *)d; const uint8_t *q = (const uint8_t *)s; while (n--) { *p++ = *q++; } return d; }

/* cos for the tables (init only): range-reduced Taylor series, double precision */
static double kcos(double x)
{
    const double PI = 3.14159265358979323846, TWO_PI = 6.28318530717958647692;
    double t, s, x2;
    int i, sign = 1;
    x = x - TWO_PI * (double)(long long)(x / TWO_PI);
    if (x < 0) x = -x;
    if (x > PI) x = TWO_PI - x;               /* cos is even and 2π-periodic */
    if (x > PI / 2) { x = PI - x; sign = -1; } /* cos(π - x) = -cos x */
    x2 = x * x; t = 1; s = 1;
    for (i = 1; i < 14; i++) { t *= -x2 / ((2 * i - 1) * (2 * i)); s += t; }
    return sign * s;
}

/* ---------------------------------------------------------------- math (dcamath.h) */
static inline int32_t norm__(int64_t a, int bits) { return bits > 0 ? (int32_t)((a + ((int64_t)1 << (bits - 1))) >> bits) : (int32_t)a; }
static inline int32_t mul__(int32_t a, int32_t b, int bits) { return norm__((int64_t)a * b, bits); }
static inline int32_t norm13(int64_t a) { return norm__(a, 13); }
static inline int32_t mul17(int32_t a, int32_t b) { return mul__(a, b, 17); }
static inline int32_t mul23(int32_t a, int32_t b) { return mul__(a, b, 23); }
static inline int32_t clip23(int32_t a)
{
    if ((uint32_t)(a + (1 << 23)) & ~((1u << 24) - 1)) return (a >> 31) ^ ((1 << 23) - 1);
    return a;
}
static inline int av_log2_64(int64_t v) { int n = 0; while (v > 1) { v >>= 1; n++; } return n; }

/* ---------------------------------------------------------------- bit reader */
#define IN_MAX 65536
static uint8_t g_in[IN_MAX + 16];   /* the frame; 16 zero bytes after it: reads past the end are harmless */
typedef struct { const uint8_t *buf; int index, size_bits; } Bits;
static Bits gb;

static inline uint32_t show32(Bits *b)
{
    const uint8_t *p = b->buf + (b->index >> 3);
    uint32_t v = ((uint32_t)p[0] << 24) | ((uint32_t)p[1] << 16) | ((uint32_t)p[2] << 8) | p[3];
    int sh = b->index & 7;
    if (sh) v = (v << sh) | (p[4] >> (8 - sh));
    return v;
}
static inline int get_bits_left(Bits *b) { return b->size_bits - b->index; }
static inline uint32_t get_bits(Bits *b, int n)
{
    uint32_t v;
    if (!n) return 0;
    if (b->index > b->size_bits) b->index = b->size_bits;   /* (stays in the padding) */
    v = show32(b) >> (32 - n);
    b->index += n;
    return v;
}
static inline uint32_t get_bits1(Bits *b) { return get_bits(b, 1); }
static inline void skip_bits(Bits *b, int n) { b->index += n; }
static inline int32_t get_sbits(Bits *b, int n) { uint32_t v = get_bits(b, n); return (int32_t)(v << (32 - n)) >> (32 - n); }

/* ---------------------------------------------------------------- Huffman (from code lengths) */
/* ff_vlc_init_from_lengths: codes handed out in the listed order, left-aligned in 32 bits. */
typedef struct { uint16_t first, count; int16_t offset; } Vlc;
#define VLC_ENTRIES 2800
static uint32_t vlc_code[VLC_ENTRIES];
static uint8_t  vlc_len[VLC_ENTRIES];
static int16_t  vlc_sym[VLC_ENTRIES];
static int vlc_used;
static Vlc vlc_quant_index[DCA_CODE_BOOKS][7], vlc_bit_allocation[5], vlc_scale_factor[5], vlc_transition_mode[4];

static const uint8_t bitalloc_sizes[DCA_CODE_BOOKS] = { 3, 5, 7, 9, 13, 17, 25, 33, 65, 129 };
static const int8_t bitalloc_offsets[DCA_CODE_BOOKS] = { -1, -2, -3, -4, -6, -8, -12, -16, -32, -64 };

static int vlc_make(Vlc *v, const uint8_t (*src)[2], int n, int offset)
{
    uint64_t code = 0;
    int i;
    if (vlc_used + n > VLC_ENTRIES) return -1;
    v->first = (uint16_t)vlc_used; v->count = (uint16_t)n; v->offset = (int16_t)offset;
    for (i = 0; i < n; i++) {
        int len = src[i][1];
        vlc_code[vlc_used + i] = (uint32_t)code;
        vlc_len[vlc_used + i] = (uint8_t)len;
        vlc_sym[vlc_used + i] = (int16_t)(src[i][0] + offset);
        code += (uint64_t)1 << (32 - len);
    }
    vlc_used += n;
    return code == ((uint64_t)1 << 32) ? 0 : 0;   /* (incomplete code books exist: not an error) */
}
static int get_vlc(Bits *b, const Vlc *v)
{
    uint32_t x = show32(b);
    int lo = v->first, hi = v->first + v->count - 1;
    while (lo < hi) {   /* the last entry whose code is <= x */
        int mid = (lo + hi + 1) >> 1;
        if (vlc_code[mid] <= x) lo = mid; else hi = mid - 1;
    }
    b->index += vlc_len[lo];
    return vlc_sym[lo];
}
static int vlc_init(void)
{
    const uint8_t (*src)[2] = ff_dca_vlc_src_tables;
    int i, j;
    vlc_used = 0;
    for (i = 0; i < DCA_CODE_BOOKS; i++)
        for (j = 0; j < ff_dca_quant_index_group_size[i]; j++) { if (vlc_make(&vlc_quant_index[i][j], src, bitalloc_sizes[i], bitalloc_offsets[i]) < 0) return -1; src += bitalloc_sizes[i]; }
    for (i = 0; i < 5; i++) { if (vlc_make(&vlc_bit_allocation[i], src, 12, 1) < 0) return -1; src += 12; }
    for (i = 0; i < 5; i++) { if (vlc_make(&vlc_scale_factor[i], src, 129, -64) < 0) return -1; src += 129; }
    for (i = 0; i < 4; i++) { if (vlc_make(&vlc_transition_mode[i], src, 4, 0) < 0) return -1; src += 4; }
    return 0;
}

/* ---------------------------------------------------------------- decoder state */
#define DCA_CHANNELS          7
#define DCA_SUBBANDS          32
#define DCA_SUBFRAMES         16
#define DCA_SUBBAND_SAMPLES   8
#define DCA_PCMBLOCK_SAMPLES  32
#define DCA_ABITS_MAX         26
#define NPCMBLOCKS_MAX        128
#define ERR_INVALID           (-1)
#define ERR_UNSUPPORTED       (-2)

enum { AMODE_MONO, AMODE_MONO_DUAL, AMODE_STEREO, AMODE_STEREO_SUMDIFF, AMODE_STEREO_TOTAL, AMODE_3F, AMODE_2F1R, AMODE_3F1R, AMODE_2F2R, AMODE_3F2R, AMODE_COUNT };
/* each primary channel's place: 0 C, 1 L, 2 R, 3 Ls, 4 Rs, 6 Cs (dca_core.c's prm_ch_to_spkr_map) */
enum { SP_C, SP_L, SP_R, SP_LS, SP_RS, SP_LFE, SP_CS };
static const int8_t prm_ch_to_spkr[AMODE_COUNT][5] = {
    { SP_C, -1, -1, -1, -1 }, { SP_L, SP_R, -1, -1, -1 }, { SP_L, SP_R, -1, -1, -1 }, { SP_L, SP_R, -1, -1, -1 }, { SP_L, SP_R, -1, -1, -1 },
    { SP_C, SP_L, SP_R, -1, -1 }, { SP_L, SP_R, SP_CS, -1, -1 }, { SP_C, SP_L, SP_R, SP_CS, -1 }, { SP_L, SP_R, SP_LS, SP_RS, -1 }, { SP_C, SP_L, SP_R, SP_LS, SP_RS }
};
static const uint32_t sample_rates[16] = { 0, 8000, 16000, 32000, 0, 0, 11025, 22050, 44100, 0, 0, 12000, 24000, 48000, 96000, 192000 };
static const uint8_t block_code_nbits[7] = { 7, 10, 12, 13, 15, 17, 19 };

static struct {
    int crc_present, npcmblocks, frame_size, audio_mode, sample_rate, bit_rate, drc_present, ts_present, aux_present;
    int ext_audio_type, ext_audio_present, sync_ssf, lfe_present, predictor_history, filter_perfect, sumdiff_front, sumdiff_surround;
    int nsubframes, nchannels;
    int8_t nsubbands[DCA_CHANNELS], subband_vq_start[DCA_CHANNELS], joint_intensity_index[DCA_CHANNELS], transition_mode_sel[DCA_CHANNELS];
    int8_t scale_factor_sel[DCA_CHANNELS], bit_allocation_sel[DCA_CHANNELS], quant_index_sel[DCA_CHANNELS][DCA_CODE_BOOKS];
    int32_t scale_factor_adj[DCA_CHANNELS][DCA_CODE_BOOKS];
    int8_t nsubsubframes[DCA_SUBFRAMES];
    int8_t prediction_mode[DCA_CHANNELS][DCA_SUBBANDS];
    int16_t prediction_vq_index[DCA_CHANNELS][DCA_SUBBANDS];
    int8_t bit_allocation[DCA_CHANNELS][DCA_SUBBANDS];
    int8_t transition_mode[DCA_SUBFRAMES][DCA_CHANNELS][DCA_SUBBANDS];
    int32_t scale_factors[DCA_CHANNELS][DCA_SUBBANDS][2];
    int8_t joint_scale_sel[DCA_CHANNELS];
    int32_t joint_scale_factors[DCA_CHANNELS][DCA_SUBBANDS];
} s;

/* subband samples: [ch][band][DCA_ADPCM_COEFFS history + npcmblocks] */
#define SB_STRIDE (DCA_ADPCM_COEFFS + NPCMBLOCKS_MAX)
static int32_t sb_buf[DCA_CHANNELS][DCA_SUBBANDS][SB_STRIDE];
#define SB(ch, band) (&sb_buf[ch][band][DCA_ADPCM_COEFFS])

/* ---------------------------------------------------------------- the stereo mixdown's QMF synthesis */
static float imdct_cos[32][32];   /* half IMDCT, N = 64 */
static struct { float hist1[1024]; float hist2[32]; int offset; } synth[5];
static int16_t g_out[NPCMBLOCKS_MAX * DCA_PCMBLOCK_SAMPLES * 6];   /* stereo or 5.1, interleaved */
static int out_layout = 2;        /* 2: the stereo mixdown; 6: 5.1 (L C R Ls Rs LFE) */
#define LFE_HISTORY 8
static int32_t lfe_buf[LFE_HISTORY + NPCMBLOCKS_MAX];   /* the LFE's decimated samples, its history first */
static int lfe_pos;
static int out_samples;
static int band_limit = 32;   /* subbands kept (an output rate below the source's: the rest zeroed, no aliasing) */

static void imdct_half32(float *out, const float *in)
{
    int i, j;
    for (i = 0; i < 32; i++) {
        float a = 0;
        for (j = 0; j < 32; j++) a += in[j] * imdct_cos[i][j];
        out[i] = a;
    }
}
/* synth_filter.c's synth_filter_float, with the IMDCT above */
static void synth_filter(int c, const float window[512], float out[32], const float in[32], float scale)
{
    float *synth_buf = synth[c].hist1 + synth[c].offset, *synth_buf2 = synth[c].hist2;
    int i, j, offset = synth[c].offset;
    imdct_half32(synth_buf, in);
    for (i = 0; i < 16; i++) {
        float a = synth_buf2[i], b = synth_buf2[i + 16], cc = 0, d = 0;
        for (j = 0; j < 512 - offset; j += 64) {
            a  += window[i + j     ] * (-synth_buf[15 - i + j]);
            b  += window[i + j + 16] * ( synth_buf[     i + j]);
            cc += window[i + j + 32] * ( synth_buf[16 + i + j]);
            d  += window[i + j + 48] * ( synth_buf[31 - i + j]);
        }
        for (; j < 512; j += 64) {
            a  += window[i + j     ] * (-synth_buf[15 - i + j - 512]);
            b  += window[i + j + 16] * ( synth_buf[     i + j - 512]);
            cc += window[i + j + 32] * ( synth_buf[16 + i + j - 512]);
            d  += window[i + j + 48] * ( synth_buf[31 - i + j - 512]);
        }
        out[i] = a * scale; out[i + 16] = b * scale;
        synth_buf2[i] = cc; synth_buf2[i + 16] = d;
    }
    synth[c].offset = (offset - 32) & 511;
}

/* ---------------------------------------------------------------- parsing (dca_core.c) */
static int parse_frame_header(void)
{
    int sr_code, br_code, pcmr;
    if (get_bits(&gb, 32) != 0x7FFE8001u) return ERR_INVALID;
    skip_bits(&gb, 1);                                    /* normal frame */
    if (get_bits(&gb, 5) + 1 != DCA_PCMBLOCK_SAMPLES) return ERR_UNSUPPORTED;   /* deficit samples */
    s.crc_present = get_bits1(&gb);
    s.npcmblocks = get_bits(&gb, 7) + 1;
    if (s.npcmblocks & (DCA_SUBBAND_SAMPLES - 1)) return ERR_UNSUPPORTED;
    s.frame_size = get_bits(&gb, 14) + 1;
    if (s.frame_size < 96) return ERR_INVALID;
    s.audio_mode = get_bits(&gb, 6);
    if (s.audio_mode >= AMODE_COUNT) return ERR_UNSUPPORTED;
    sr_code = get_bits(&gb, 4);
    s.sample_rate = sample_rates[sr_code];
    if (!s.sample_rate) return ERR_INVALID;
    br_code = get_bits(&gb, 5);
    s.bit_rate = ff_dca_bit_rates[br_code];
    if (get_bits1(&gb)) return ERR_INVALID;              /* reserved */
    s.drc_present = get_bits1(&gb);
    s.ts_present = get_bits1(&gb);
    s.aux_present = get_bits1(&gb);
    skip_bits(&gb, 1);                                    /* HDCD */
    s.ext_audio_type = get_bits(&gb, 3);
    s.ext_audio_present = get_bits1(&gb);
    s.sync_ssf = get_bits1(&gb);
    s.lfe_present = get_bits(&gb, 2);
    if (s.lfe_present == 3) return ERR_INVALID;
    s.predictor_history = get_bits1(&gb);
    if (s.crc_present) skip_bits(&gb, 16);
    s.filter_perfect = get_bits1(&gb);
    skip_bits(&gb, 4 + 2);                                /* encoder revision, copy history */
    pcmr = get_bits(&gb, 3);
    if (pcmr == 4 || pcmr == 7) return ERR_INVALID;
    s.sumdiff_front = get_bits1(&gb);
    s.sumdiff_surround = get_bits1(&gb);
    skip_bits(&gb, 4);                                    /* dialog normalization */
    return 0;
}

static int parse_coding_header(void)
{
    int n, ch;
    if (get_bits_left(&gb) < 0) return ERR_INVALID;
    s.nsubframes = get_bits(&gb, 4) + 1;
    s.nchannels = get_bits(&gb, 3) + 1;
    if (s.nchannels != ff_dca_channels[s.audio_mode] || s.nchannels > 5) return ERR_INVALID;
    for (ch = 0; ch < s.nchannels; ch++) {
        s.nsubbands[ch] = get_bits(&gb, 5) + 2;
        if (s.nsubbands[ch] > DCA_SUBBANDS) return ERR_INVALID;
    }
    for (ch = 0; ch < s.nchannels; ch++) s.subband_vq_start[ch] = get_bits(&gb, 5) + 1;
    for (ch = 0; ch < s.nchannels; ch++) {
        n = get_bits(&gb, 3);
        if (n > s.nchannels) return ERR_INVALID;
        s.joint_intensity_index[ch] = n;
    }
    for (ch = 0; ch < s.nchannels; ch++) s.transition_mode_sel[ch] = get_bits(&gb, 2);
    for (ch = 0; ch < s.nchannels; ch++) {
        s.scale_factor_sel[ch] = get_bits(&gb, 3);
        if (s.scale_factor_sel[ch] == 7) return ERR_INVALID;
    }
    for (ch = 0; ch < s.nchannels; ch++) {
        s.bit_allocation_sel[ch] = get_bits(&gb, 3);
        if (s.bit_allocation_sel[ch] == 7) return ERR_INVALID;
    }
    for (n = 0; n < DCA_CODE_BOOKS; n++)
        for (ch = 0; ch < s.nchannels; ch++)
            s.quant_index_sel[ch][n] = get_bits(&gb, ff_dca_quant_index_sel_nbits[n]);
    for (n = 0; n < DCA_CODE_BOOKS; n++)
        for (ch = 0; ch < s.nchannels; ch++)
            if (s.quant_index_sel[ch][n] < ff_dca_quant_index_group_size[n])
                s.scale_factor_adj[ch][n] = ff_dca_scale_factor_adj[get_bits(&gb, 2)];
    if (s.crc_present) skip_bits(&gb, 16);
    return 0;
}

static int parse_scale(int *scale_index, int sel)
{
    const uint32_t *scale_table;
    unsigned int scale_size;
    if (sel > 5) { scale_table = ff_dca_scale_factor_quant7; scale_size = 128; }
    else { scale_table = ff_dca_scale_factor_quant6; scale_size = 64; }
    if (sel < 5) *scale_index += get_vlc(&gb, &vlc_scale_factor[sel]);
    else *scale_index = get_bits(&gb, sel + 1);
    if ((unsigned int)*scale_index >= scale_size) return ERR_INVALID;
    return scale_table[*scale_index];
}
static int parse_joint_scale(int sel)
{
    int scale_index;
    if (sel < 5) scale_index = get_vlc(&gb, &vlc_scale_factor[sel]);
    else scale_index = get_bits(&gb, sel + 1);
    scale_index += 64;
    if ((unsigned int)scale_index >= 129) return ERR_INVALID;
    return ff_dca_joint_scale_factors[scale_index];
}

static int parse_subframe_header(int sf)
{
    int ch, band, ret;
    if (get_bits_left(&gb) < 0) return ERR_INVALID;
    s.nsubsubframes[sf] = get_bits(&gb, 2) + 1;
    skip_bits(&gb, 3);
    for (ch = 0; ch < s.nchannels; ch++)
        for (band = 0; band < s.nsubbands[ch]; band++)
            s.prediction_mode[ch][band] = get_bits1(&gb);
    for (ch = 0; ch < s.nchannels; ch++)
        for (band = 0; band < s.nsubbands[ch]; band++)
            if (s.prediction_mode[ch][band]) s.prediction_vq_index[ch][band] = get_bits(&gb, 12);
    for (ch = 0; ch < s.nchannels; ch++) {
        int sel = s.bit_allocation_sel[ch];
        for (band = 0; band < s.subband_vq_start[ch]; band++) {
            int abits = sel < 5 ? get_vlc(&gb, &vlc_bit_allocation[sel]) : (int)get_bits(&gb, sel - 1);
            if (abits > DCA_ABITS_MAX) return ERR_INVALID;
            s.bit_allocation[ch][band] = abits;
        }
    }
    for (ch = 0; ch < s.nchannels; ch++) {
        memset(s.transition_mode[sf][ch], 0, sizeof(s.transition_mode[0][0]));
        if (s.nsubsubframes[sf] > 1) {
            int sel = s.transition_mode_sel[ch];
            for (band = 0; band < s.subband_vq_start[ch]; band++)
                if (s.bit_allocation[ch][band]) s.transition_mode[sf][ch][band] = get_vlc(&gb, &vlc_transition_mode[sel]);
        }
    }
    for (ch = 0; ch < s.nchannels; ch++) {
        int sel = s.scale_factor_sel[ch], scale_index = 0;
        for (band = 0; band < s.subband_vq_start[ch]; band++) {
            if (s.bit_allocation[ch][band]) {
                if ((ret = parse_scale(&scale_index, sel)) < 0) return ret;
                s.scale_factors[ch][band][0] = ret;
                if (s.transition_mode[sf][ch][band]) {
                    if ((ret = parse_scale(&scale_index, sel)) < 0) return ret;
                    s.scale_factors[ch][band][1] = ret;
                }
            } else {
                s.scale_factors[ch][band][0] = 0;
            }
        }
        for (band = s.subband_vq_start[ch]; band < s.nsubbands[ch]; band++) {
            if ((ret = parse_scale(&scale_index, sel)) < 0) return ret;
            s.scale_factors[ch][band][0] = ret;
        }
    }
    for (ch = 0; ch < s.nchannels; ch++) {
        if (s.joint_intensity_index[ch]) {
            s.joint_scale_sel[ch] = get_bits(&gb, 3);
            if (s.joint_scale_sel[ch] == 7) return ERR_INVALID;
        }
    }
    for (ch = 0; ch < s.nchannels; ch++) {
        int src_ch = s.joint_intensity_index[ch] - 1;
        if (src_ch >= 0) {
            int sel = s.joint_scale_sel[ch];
            for (band = s.nsubbands[ch]; band < s.nsubbands[src_ch]; band++) {
                if ((ret = parse_joint_scale(sel)) < 0) return ret;
                s.joint_scale_factors[ch][band] = ret;
            }
        }
    }
    if (s.drc_present) skip_bits(&gb, 8);
    if (s.crc_present) skip_bits(&gb, 16);
    return 0;
}

static int decode_blockcodes(int code1, int code2, int levels, int32_t *audio)
{
    int offset = (levels - 1) / 2, n, div;
    for (n = 0; n < DCA_SUBBAND_SAMPLES / 2; n++) { div = code1 / levels; audio[n] = code1 - div * levels - offset; code1 = div; }
    for (; n < DCA_SUBBAND_SAMPLES; n++) { div = code2 / levels; audio[n] = code2 - div * levels - offset; code2 = div; }
    return code1 | code2;
}
static int extract_audio(int32_t *audio, int abits, int ch)
{
    int i;
    if (abits == 0) { memset(audio, 0, DCA_SUBBAND_SAMPLES * sizeof(*audio)); return 0; }
    if (abits <= DCA_CODE_BOOKS) {
        int sel = s.quant_index_sel[ch][abits - 1];
        if (sel < ff_dca_quant_index_group_size[abits - 1]) {
            for (i = 0; i < DCA_SUBBAND_SAMPLES; i++) audio[i] = get_vlc(&gb, &vlc_quant_index[abits - 1][sel]);
            return 1;
        }
        if (abits <= 7) {
            int code1 = get_bits(&gb, block_code_nbits[abits - 1]);
            int code2 = get_bits(&gb, block_code_nbits[abits - 1]);
            if (decode_blockcodes(code1, code2, ff_dca_quant_levels[abits], audio)) return ERR_INVALID;
            return 0;
        }
    }
    for (i = 0; i < DCA_SUBBAND_SAMPLES; i++) audio[i] = get_sbits(&gb, abits - 3);
    return 0;
}

static void dequantize(int32_t *output, const int32_t *input, int32_t step_size, int32_t scale, int len)
{
    int64_t step_scale = (int64_t)step_size * scale;
    int n, shift = 0;
    if (step_scale > (1 << 23)) { shift = av_log2_64(step_scale >> 23) + 1; step_scale >>= shift; }
    for (n = 0; n < len; n++) output[n] = clip23(norm__(input[n] * step_scale, 22 - shift));
}

static int32_t adpcm_predict(int pred_vq_index, const int32_t *input)
{
    const int16_t *coeff = ff_dca_adpcm_vb[pred_vq_index];
    int64_t pred = 0;
    int i;
    for (i = 0; i < DCA_ADPCM_COEFFS; i++) pred += (int64_t)input[DCA_ADPCM_COEFFS - 1 - i] * coeff[i];
    return clip23(norm13(pred));
}

static int parse_subframe_audio(int sf, int *sub_pos)
{
    int32_t audio[16], scale;
    int n, ssf, ofs, ch, band, i, j;
    int nsamples = s.nsubsubframes[sf] * DCA_SUBBAND_SAMPLES;
    if (*sub_pos + nsamples > s.npcmblocks) return ERR_INVALID;
    if (get_bits_left(&gb) < 0) return ERR_INVALID;

    /* VQ encoded subbands (dcadsp.c's decode_hf) */
    for (ch = 0; ch < s.nchannels; ch++) {
        int32_t vq_index[DCA_SUBBANDS];
        for (band = s.subband_vq_start[ch]; band < s.nsubbands[ch]; band++) vq_index[band] = get_bits(&gb, 10);
        for (band = s.subband_vq_start[ch]; band < s.nsubbands[ch]; band++) {
            const int8_t *coeff = ff_dca_high_freq_vq[vq_index[band]];
            int32_t sc = s.scale_factors[ch][band][0], *dst = SB(ch, band);
            for (j = 0; j < nsamples; j++) dst[j + *sub_pos] = clip23((coeff[j] * sc + (1 << 3)) >> 4);
        }
    }

    /* LFE (dca_core.c's parse_subframe_audio): its decimated samples, scaled */
    if (s.lfe_present) {
        int nlfesamples = 2 * s.lfe_present * s.nsubsubframes[sf], index;
        int32_t lfe[32];
        if (nlfesamples > 32 || lfe_pos + nlfesamples > LFE_HISTORY + NPCMBLOCKS_MAX) return ERR_INVALID;
        for (n = 0; n < nlfesamples; n++) lfe[n] = get_sbits(&gb, 8);
        index = get_bits(&gb, 8);
        if (index >= 128) return ERR_INVALID;
        scale = mul23(4697620 /* 0.035 * (1 << 27) */, (int32_t)ff_dca_scale_factor_quant7[index]);
        for (n = 0; n < nlfesamples; n++) lfe_buf[lfe_pos++] = clip23((lfe[n] * scale) >> 4);
    }

    for (ssf = 0, ofs = *sub_pos; ssf < s.nsubsubframes[sf]; ssf++) {
        for (ch = 0; ch < s.nchannels; ch++) {
            if (get_bits_left(&gb) < 0) return ERR_INVALID;
            for (band = 0; band < s.subband_vq_start[ch]; band++) {
                int ret, trans_ssf, abits = s.bit_allocation[ch][band];
                int32_t step_size;
                if ((ret = extract_audio(audio, abits, ch)) < 0) return ret;
                step_size = s.bit_rate == 3 ? ff_dca_lossless_quant[abits] : ff_dca_lossy_quant[abits];
                trans_ssf = s.transition_mode[sf][ch][band];
                scale = (trans_ssf == 0 || ssf < trans_ssf) ? s.scale_factors[ch][band][0] : s.scale_factors[ch][band][1];
                if (ret > 0) { int64_t adj = s.scale_factor_adj[ch][abits - 1]; scale = clip23((int32_t)(adj * scale >> 22)); }
                dequantize(SB(ch, band) + ofs, audio, step_size, scale, DCA_SUBBAND_SAMPLES);
            }
        }
        if ((ssf == s.nsubsubframes[sf] - 1 || s.sync_ssf) && get_bits(&gb, 16) != 0xffff) return ERR_INVALID;   /* DSYNC */
        ofs += DCA_SUBBAND_SAMPLES;
    }

    /* inverse ADPCM */
    for (ch = 0; ch < s.nchannels; ch++)
        for (i = 0; i < s.nsubbands[ch]; i++)
            if (s.prediction_mode[ch][i]) {
                int32_t *ptr = SB(ch, i) + *sub_pos;
                for (j = 0; j < nsamples; j++) ptr[j] = clip23(ptr[j] + adpcm_predict(s.prediction_vq_index[ch][i], ptr + j - DCA_ADPCM_COEFFS));
            }

    /* joint subband coding (dcadsp.c's decode_joint) */
    for (ch = 0; ch < s.nchannels; ch++) {
        int src_ch = s.joint_intensity_index[ch] - 1;
        if (src_ch >= 0)
            for (i = s.nsubbands[ch]; i < s.nsubbands[src_ch]; i++) {
                int32_t sc = s.joint_scale_factors[ch][i], *dst = SB(ch, i), *src = SB(src_ch, i);
                for (j = 0; j < nsamples; j++) dst[j + *sub_pos] = clip23(mul17(src[j + *sub_pos], sc));
            }
    }
    *sub_pos = ofs;
    (void)n;
    return 0;
}

static void erase_adpcm_history(void)
{
    int ch, band;
    for (ch = 0; ch < DCA_CHANNELS; ch++)
        for (band = 0; band < DCA_SUBBANDS; band++) memset(sb_buf[ch][band], 0, DCA_ADPCM_COEFFS * sizeof(int32_t));
}

static int parse_frame_data(void)
{
    int sf, ch, ret, band, sub_pos = 0;
    lfe_pos = LFE_HISTORY;
    if ((ret = parse_coding_header()) < 0) return ret;
    for (sf = 0; sf < s.nsubframes; sf++) {
        if ((ret = parse_subframe_header(sf)) < 0) return ret;
        if ((ret = parse_subframe_audio(sf, &sub_pos)) < 0) return ret;
    }
    for (ch = 0; ch < s.nchannels; ch++) {
        int nsubbands = s.nsubbands[ch];
        if (s.joint_intensity_index[ch] && s.nsubbands[s.joint_intensity_index[ch] - 1] > nsubbands) nsubbands = s.nsubbands[s.joint_intensity_index[ch] - 1];
        for (band = 0; band < nsubbands; band++) {
            int32_t *samples = sb_buf[ch][band];
            memcpy(samples, samples + s.npcmblocks, DCA_ADPCM_COEFFS * sizeof(int32_t));
        }
        for (; band < DCA_SUBBANDS; band++) memset(sb_buf[ch][band], 0, sizeof(sb_buf[0][0]));
    }
    return 0;
}

/* ---------------------------------------------------------------- the mixdown and the filter */
#define M3DB 0.70710678f
static void filter_stereo(void)
{
    const float *window = s.filter_perfect ? ff_dca_fir_32bands_perfect : ff_dca_fir_32bands_nonperfect;
    float coef[5][2], gain, in[2][32], pcm[2][32], sp[7];
    int ch, i, j, k, c, hasC = 0, hasS = 0;
    const float scale = 1.0f / (1 << 17);
    int sdf = (s.sumdiff_front && s.audio_mode > AMODE_MONO) || s.audio_mode == AMODE_STEREO_SUMDIFF;
    int sds = s.sumdiff_surround && s.audio_mode >= AMODE_2F2R;

    for (ch = 0; ch < s.nchannels; ch++) { int p = prm_ch_to_spkr[s.audio_mode][ch]; if (p == SP_C) hasC = 1; if (p >= SP_LS) hasS = 1; }
    gain = 1.0f / (1.0f + (hasC && s.audio_mode != AMODE_MONO ? M3DB : 0) + (hasS ? M3DB : 0));
    for (ch = 0; ch < 7; ch++) sp[ch] = 0;

    for (j = 0; j < s.npcmblocks; j++) {
        for (i = 0; i < 32; i++) {
            float sign = ((i - 1) & 2) ? -1.0f : 1.0f, l, r;
            if (i >= band_limit) { in[0][i] = in[1][i] = 0; continue; }
            for (ch = 0; ch < s.nchannels; ch++) sp[prm_ch_to_spkr[s.audio_mode][ch]] = (float)SB(ch, i)[j];
            if (sdf) { float a = sp[SP_L], b = sp[SP_R]; sp[SP_L] = a + b; sp[SP_R] = a - b; }
            if (sds) { float a = sp[SP_LS], b = sp[SP_RS]; sp[SP_LS] = a + b; sp[SP_RS] = a - b; }
            if (s.audio_mode == AMODE_MONO) { l = r = sp[SP_C]; }
            else {
                l = sp[SP_L] + M3DB * sp[SP_C] + M3DB * sp[SP_LS] + M3DB * sp[SP_CS];
                r = sp[SP_R] + M3DB * sp[SP_C] + M3DB * sp[SP_RS] + M3DB * sp[SP_CS];
                l *= gain; r *= gain;
            }
            in[0][i] = sign * l; in[1][i] = sign * r;
        }
        for (c = 0; c < 2; c++) synth_filter(c, window, pcm[c], in[c], scale);
        for (k = 0; k < 32; k++)
            for (c = 0; c < 2; c++) {
                float v = pcm[c][k] * 32768.0f;
                int x = (int)(v < 0 ? v - 0.5f : v + 0.5f);
                g_out[(j * 32 + k) * 2 + c] = (int16_t)(x > 32767 ? 32767 : x < -32768 ? -32768 : x);
            }
    }
    (void)coef;
}

/* 5.1, L C R Ls Rs LFE: each speaker's subbands synthesized (a centre surround split into
 * both surrounds), the LFE interpolated (dcadsp.c's lfe_fir_float_c). */
static float lfe_pcm[NPCMBLOCKS_MAX * DCA_PCMBLOCK_SAMPLES];
static void filter_51(void)
{
    const float *window = s.filter_perfect ? ff_dca_fir_32bands_perfect : ff_dca_fir_32bands_nonperfect;
    static const int8_t order[5] = { SP_L, SP_C, SP_R, SP_LS, SP_RS };
    float in[5][32], pcm[5][32], sp[7];
    int ch, i, j, k, c, n;
    const float scale = 1.0f / (1 << 17);
    int sdf = (s.sumdiff_front && s.audio_mode > AMODE_MONO) || s.audio_mode == AMODE_STEREO_SUMDIFF;
    int sds = s.sumdiff_surround && s.audio_mode >= AMODE_2F2R;
    int nsamples = s.npcmblocks * DCA_PCMBLOCK_SAMPLES;

    if (s.lfe_present) {
        int dec = s.lfe_present == 1, factor = 64 << dec, ncoeffs = 8 >> dec, nlfe = s.npcmblocks >> (dec + 1);
        const float *coeff = dec ? ff_dca_lfe_fir_128 : ff_dca_lfe_fir_64;
        float *out = lfe_pcm;
        for (i = 0; i < nlfe; i++) {
            const int32_t *x = lfe_buf + LFE_HISTORY + i;
            for (j = 0; j < factor / 2; j++) {
                float a = 0, b = 0;
                for (k = 0; k < ncoeffs; k++) { a += coeff[j * ncoeffs + k] * (float)x[-k]; b += coeff[255 - j * ncoeffs - k] * (float)x[-k]; }
                out[j] = a; out[factor / 2 + j] = b;
            }
            out += factor;
        }
        for (n = LFE_HISTORY - 1; n >= 0; n--) lfe_buf[n] = lfe_buf[nlfe + n];
    } else {
        for (i = 0; i < nsamples; i++) lfe_pcm[i] = 0;
    }
    for (ch = 0; ch < 7; ch++) sp[ch] = 0;
    for (j = 0; j < s.npcmblocks; j++) {
        for (i = 0; i < 32; i++) {
            float sign = ((i - 1) & 2) ? -1.0f : 1.0f;
            if (i >= band_limit) { for (c = 0; c < 5; c++) in[c][i] = 0; continue; }
            for (ch = 0; ch < s.nchannels; ch++) sp[prm_ch_to_spkr[s.audio_mode][ch]] = (float)SB(ch, i)[j];
            if (sdf) { float a = sp[SP_L], b = sp[SP_R]; sp[SP_L] = a + b; sp[SP_R] = a - b; }
            if (sds) { float a = sp[SP_LS], b = sp[SP_RS]; sp[SP_LS] = a + b; sp[SP_RS] = a - b; }
            for (c = 0; c < 5; c++) {
                float v = sp[order[c]];
                if (c >= 3) v += M3DB * sp[SP_CS];
                in[c][i] = sign * v;
            }
        }
        for (c = 0; c < 5; c++) synth_filter(c, window, pcm[c], in[c], scale);
        for (k = 0; k < 32; k++) {
            int16_t *o = g_out + (j * 32 + k) * 6;
            for (c = 0; c < 6; c++) {
                float v = (c < 5 ? pcm[c][k] : lfe_pcm[j * 32 + k]) * 32768.0f;
                int x = (int)(v < 0 ? v - 0.5f : v + 0.5f);
                o[c] = (int16_t)(x > 32767 ? 32767 : x < -32768 ? -32768 : x);
            }
        }
    }
}

/* ---------------------------------------------------------------- the module's interface */
static int inited;

/* 2: dts_out() is the stereo mixdown; 6: 5.1, L C R Ls Rs LFE (a clean start: dts_reset). */
EXPORT void dts_layout(int n) { out_layout = n == 6 ? 6 : 2; }

EXPORT uint8_t *dts_in(void) { return g_in; }
EXPORT int16_t *dts_out(void) { return g_out; }
EXPORT int dts_in_max(void) { return IN_MAX; }

/* Back to a clean start (a jump: the next frame isn't the one after the last). */
EXPORT void dts_reset(void)
{
    memset(sb_buf, 0, sizeof(sb_buf));
    memset(synth, 0, sizeof(synth));
    memset(lfe_buf, 0, sizeof(lfe_buf));
}

EXPORT int dts_init(void)
{
    int i, j;
    if (!inited) {
        if (vlc_init() < 0) return -1;
        for (i = 0; i < 32; i++)
            for (j = 0; j < 32; j++)
                imdct_cos[i][j] = -(float)kcos(3.14159265358979323846 / 32.0 * (i + 32 + 0.5) * (j + 0.5));
        inited = 1;
    }
    dts_reset();
    return 0;
}

/* One frame (a DTS core frame, maybe followed by a DTS-HD substream) of len bytes at dts_in():
 * its stereo mixdown (or 5.1: dts_layout) at dts_out() (16-bit, interleaved); the samples per
 * channel, or < 0. */
EXPORT int dts_decode(int len)
{
    int ret;
    if (!inited && dts_init() < 0) return -1;
    if (len < 16 || len > IN_MAX) return ERR_INVALID;
    memset(g_in + len, 0, 16);
    gb.buf = g_in; gb.index = 0; gb.size_bits = len * 8;
    if ((ret = parse_frame_header()) < 0) return ret;
    if (s.frame_size > len) return ERR_INVALID;
    gb.size_bits = s.frame_size * 8;
    if (!s.predictor_history) erase_adpcm_history();
    if ((ret = parse_frame_data()) < 0) return ret;
    if (out_layout == 6) filter_51(); else filter_stereo();
    out_samples = s.npcmblocks * DCA_PCMBLOCK_SAMPLES;
    return out_samples;
}

EXPORT int dts_rate(void) { return s.sample_rate; }
EXPORT int dts_channels(void) { return s.nchannels + (s.lfe_present ? 1 : 0); }
EXPORT int dts_frame_size(void) { return s.frame_size; }
EXPORT int dts_bit_rate(void) { return s.bit_rate; }
EXPORT int dts_amode(void) { return s.audio_mode; }

/* ---------------------------------------------------------------- a resampler, for PCM that fits the DTS's room */
/* Linear interpolation from dts_out() at the source rate to rs_out() at another; the count per
 * call follows the samples in so far (output sample k is input time k * in / out), so it is the
 * same whatever the frames' sizes. dts_band_limit: the subbands above the new rate's Nyquist
 * zeroed before the synthesis, so the interpolation has nothing to alias. */
static int16_t g_rs[NPCMBLOCKS_MAX * DCA_PCMBLOCK_SAMPLES * 2 * 2 + 8];
static double rs_ratio = 1;          /* input samples per output sample */
static double rs_k;                  /* the next output sample */
static double rs_have;               /* input samples seen before this call */
static int16_t rs_last[2];

EXPORT int16_t *rs_out(void) { return g_rs; }
EXPORT void dts_band_limit(int bands) { band_limit = bands < 1 ? 1 : bands > 32 ? 32 : bands; }
static int rs_fresh = 1;             /* no sample before this call's: the first one stands in */
EXPORT void rs_reset(int in_rate, int out_rate)
{
    rs_ratio = (double)in_rate / (double)out_rate;
    rs_k = 0; rs_have = 0; rs_last[0] = rs_last[1] = 0; rs_fresh = 1;
}
static double fl(double x) { return __builtin_floor(x); }
/* The next input sample is the stream's sample number at (from its start): the output carries on
 * as if it had come all the way from there, so a block's count of output samples depends on where
 * it is alone (the relay reads from wherever the player jumps; the bytes must be the same). */
EXPORT void rs_seek(double at)
{
    double k;
    rs_have = at; rs_fresh = 1;
    if (rs_ratio == 1) { rs_k = at; return; }
    k = fl((at - 1) / rs_ratio);                 /* outputs k with floor(k * ratio) < at - 1 came before */
    while (fl(k * rs_ratio) >= at - 1) k -= 1;
    while (fl(k * rs_ratio) < at - 1) k += 1;
    rs_k = k;
}
/* n input samples (stereo) at dts_out(): the output samples at rs_out(), how many */
EXPORT int rs_run(int n)
{
    int out = 0, c;
    if (rs_ratio == 1) { memcpy(g_rs, g_out, n * 4); rs_have += n; rs_k += n; return n; }
    if (rs_fresh && n > 0) { rs_last[0] = g_out[0]; rs_last[1] = g_out[1]; rs_fresh = 0; }
    for (;;) {
        double t = rs_k * rs_ratio - rs_have;   /* in this call's samples; -1: the last one before it */
        int i = (int)(t < 0 ? t - 1 : t);       /* floor */
        double f;
        if (t < 0 && t >= -1) i = -1;
        if (i + 1 >= n) break;
        f = t - i;
        for (c = 0; c < 2; c++) {
            double a = i < 0 ? rs_last[c] : g_out[i * 2 + c], b = g_out[(i + 1) * 2 + c];
            double v = a + (b - a) * f;
            g_rs[out * 2 + c] = (int16_t)(v < 0 ? v - 0.5 : v + 0.5);
        }
        out++; rs_k += 1;
        if (out >= NPCMBLOCKS_MAX * DCA_PCMBLOCK_SAMPLES * 2) break;
    }
    if (n > 0) { rs_last[0] = g_out[(n - 1) * 2]; rs_last[1] = g_out[(n - 1) * 2 + 1]; }
    rs_have += n;
    return out;
}

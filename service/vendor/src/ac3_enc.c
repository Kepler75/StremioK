/*
 * StremioK: a small AC-3 (ATSC A/52) encoder, stereo or 5.1, for the TV's service.
 *
 * Derived from FFmpeg's AC-3 encoder (libavcodec/ac3enc.c, ac3enc_float.c, ac3enc_template.c,
 * ac3.c, ac3dsp.c, ac3tab.c: Copyright (c) 2000 Fabrice Bellard, 2006-2010 Justin Ruggles,
 * 2006-2010 Prakash Punnoor), cut down to two layouts: 2/0 stereo, or 3/2 with LFE (5.1); no
 * coupling, no rematrixing, no block switching, constant bit rate, fixed bit allocation
 * parameters.
 * Per frame (6 blocks of 256 samples): KBD-windowed MDCT, exponents (new or reused per block),
 * the A/52 parametric bit allocation searched for the best SNR offset that fits, quantized
 * mantissas, both CRCs.
 *
 * GNU Lesser General Public License 2.1 or later, as FFmpeg: see dts_common.h.
 */
#include "dts_common.h"

#define BLOCKS      6
#define BLOCK_SIZE  256
#define WIN_SIZE    512
#define MAX_COEFS   256
#define BANDS       50
#define CH          6                        /* at most: L C R Ls Rs LFE */
#define EXP_REUSE   0
#define EXP_D15     1
#define EXP_D25     2
#define EXP_D45     3
#define CRC16_POLY  ((1 << 0) | (1 << 2) | (1 << 15) | (1 << 16))

/* ---------------------------------------------------------------- tables (ac3.c, ac3tab.c) */
static const uint8_t band_start_tab[BANDS + 1] = {
      0,  1,   2,   3,   4,   5,   6,   7,   8,   9,  10,  11, 12,  13,  14,  15,  16,  17,  18,  19,
     20,  21, 22,  23,  24,  25,  26,  27,  28,  31,  34,  37, 40,  43,  46,  49,  55,  61,  67,  73,
     79,  85, 97, 109, 121, 133, 157, 181, 205, 229, 253
};
static uint8_t bin_to_band_tab[253];
static const uint8_t log_add_tab[260] = {
0x40,0x3f,0x3e,0x3d,0x3c,0x3b,0x3a,0x39,0x38,0x37,0x36,0x35,0x34,0x34,0x33,0x32,0x31,0x30,0x2f,0x2f,
0x2e,0x2d,0x2c,0x2c,0x2b,0x2a,0x29,0x29,0x28,0x27,0x26,0x26,0x25,0x24,0x24,0x23,0x23,0x22,0x21,0x21,
0x20,0x20,0x1f,0x1e,0x1e,0x1d,0x1d,0x1c,0x1c,0x1b,0x1b,0x1a,0x1a,0x19,0x19,0x18,0x18,0x17,0x17,0x16,
0x16,0x15,0x15,0x15,0x14,0x14,0x13,0x13,0x13,0x12,0x12,0x12,0x11,0x11,0x11,0x10,0x10,0x10,0x0f,0x0f,
0x0f,0x0e,0x0e,0x0e,0x0d,0x0d,0x0d,0x0d,0x0c,0x0c,0x0c,0x0c,0x0b,0x0b,0x0b,0x0b,0x0a,0x0a,0x0a,0x0a,
0x0a,0x09,0x09,0x09,0x09,0x09,0x08,0x08,0x08,0x08,0x08,0x08,0x07,0x07,0x07,0x07,0x07,0x07,0x06,0x06,
0x06,0x06,0x06,0x06,0x06,0x06,0x05,0x05,0x05,0x05,0x05,0x05,0x05,0x05,0x04,0x04,0x04,0x04,0x04,0x04,
0x04,0x04,0x04,0x04,0x04,0x03,0x03,0x03,0x03,0x03,0x03,0x03,0x03,0x03,0x03,0x03,0x03,0x03,0x03,0x02,
0x02,0x02,0x02,0x02,0x02,0x02,0x02,0x02,0x02,0x02,0x02,0x02,0x02,0x02,0x02,0x02,0x02,0x02,0x01,0x01,
0x01,0x01,0x01,0x01,0x01,0x01,0x01,0x01,0x01,0x01,0x01,0x01,0x01,0x01,0x01,0x01,0x01,0x01,0x01,0x01,
0x01,0x01,0x01,0x01,0x01,0x01,0x01,0x01,0x01,0x01,
0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,
0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,
0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,
};
static const uint16_t hearing_threshold_tab[BANDS][3] = {
{ 0x04d0,0x04f0,0x0580 },{ 0x04d0,0x04f0,0x0580 },{ 0x0440,0x0460,0x04b0 },{ 0x0400,0x0410,0x0450 },
{ 0x03e0,0x03e0,0x0420 },{ 0x03c0,0x03d0,0x03f0 },{ 0x03b0,0x03c0,0x03e0 },{ 0x03b0,0x03b0,0x03d0 },
{ 0x03a0,0x03b0,0x03c0 },{ 0x03a0,0x03a0,0x03b0 },{ 0x03a0,0x03a0,0x03b0 },{ 0x03a0,0x03a0,0x03b0 },
{ 0x03a0,0x03a0,0x03a0 },{ 0x0390,0x03a0,0x03a0 },{ 0x0390,0x0390,0x03a0 },{ 0x0390,0x0390,0x03a0 },
{ 0x0380,0x0390,0x03a0 },{ 0x0380,0x0380,0x03a0 },{ 0x0370,0x0380,0x03a0 },{ 0x0370,0x0380,0x03a0 },
{ 0x0360,0x0370,0x0390 },{ 0x0360,0x0370,0x0390 },{ 0x0350,0x0360,0x0390 },{ 0x0350,0x0360,0x0390 },
{ 0x0340,0x0350,0x0380 },{ 0x0340,0x0350,0x0380 },{ 0x0330,0x0340,0x0380 },{ 0x0320,0x0340,0x0370 },
{ 0x0310,0x0320,0x0360 },{ 0x0300,0x0310,0x0350 },{ 0x02f0,0x0300,0x0340 },{ 0x02f0,0x02f0,0x0330 },
{ 0x02f0,0x02f0,0x0320 },{ 0x02f0,0x02f0,0x0310 },{ 0x0300,0x02f0,0x0300 },{ 0x0310,0x0300,0x02f0 },
{ 0x0340,0x0320,0x02f0 },{ 0x0390,0x0350,0x02f0 },{ 0x03e0,0x0390,0x0300 },{ 0x0420,0x03e0,0x0310 },
{ 0x0460,0x0420,0x0330 },{ 0x0490,0x0450,0x0350 },{ 0x04a0,0x04a0,0x03c0 },{ 0x0460,0x0490,0x0410 },
{ 0x0440,0x0460,0x0470 },{ 0x0440,0x0440,0x04a0 },{ 0x0520,0x0480,0x0460 },{ 0x0800,0x0630,0x0440 },
{ 0x0840,0x0840,0x0450 },{ 0x0840,0x0840,0x04e0 },
};
static const uint16_t frame_size_tab[38][3] = {   /* 16-bit words; [frmsizecod][fscod] */
    { 64, 69, 96 }, { 64, 70, 96 }, { 80, 87, 120 }, { 80, 88, 120 }, { 96, 104, 144 }, { 96, 105, 144 },
    { 112, 121, 168 }, { 112, 122, 168 }, { 128, 139, 192 }, { 128, 140, 192 }, { 160, 174, 240 }, { 160, 175, 240 },
    { 192, 208, 288 }, { 192, 209, 288 }, { 224, 243, 336 }, { 224, 244, 336 }, { 256, 278, 384 }, { 256, 279, 384 },
    { 320, 348, 480 }, { 320, 349, 480 }, { 384, 417, 576 }, { 384, 418, 576 }, { 448, 487, 672 }, { 448, 488, 672 },
    { 512, 557, 768 }, { 512, 558, 768 }, { 640, 696, 960 }, { 640, 697, 960 }, { 768, 835, 1152 }, { 768, 836, 1152 },
    { 896, 975, 1344 }, { 896, 976, 1344 }, { 1024, 1114, 1536 }, { 1024, 1115, 1536 }, { 1152, 1253, 1728 },
    { 1152, 1254, 1728 }, { 1280, 1393, 1920 }, { 1280, 1394, 1920 },
};
static const uint16_t bitrate_tab[19] = { 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384, 448, 512, 576, 640 };
static const uint8_t bap_tab[64] = {
    0, 1, 1, 1, 1, 1, 2, 2, 3, 3, 3, 4, 4, 5, 5, 6, 6, 6, 6, 7, 7, 7, 7, 8, 8, 8, 8, 9, 9, 9,
    9, 10, 10, 10, 10, 11, 11, 11, 11, 12, 12, 12, 12, 13, 13, 13, 13, 14, 14, 14, 14, 14, 14, 14, 14, 15, 15, 15, 15, 15,
    15, 15, 15, 15,
};
static const uint16_t bap_bits[16] = { 0, 0, 0, 3, 0, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 16 };
static const uint8_t slow_decay_tab[4] = { 0x0f, 0x11, 0x13, 0x15 };
static const uint8_t fast_decay_tab[4] = { 0x3f, 0x53, 0x67, 0x7b };
static const uint16_t slow_gain_tab[4] = { 0x540, 0x4d8, 0x478, 0x410 };
static const uint16_t db_per_bit_tab[4] = { 0x000, 0x700, 0x900, 0xb00 };
static const int16_t floor_tab[8] = { 0x2f0, 0x2b0, 0x270, 0x230, 0x1f0, 0x170, 0x0f0, (int16_t)0xf800 };
static const uint16_t fast_gain_tab[8] = { 0x080, 0x100, 0x180, 0x200, 0x280, 0x300, 0x380, 0x400 };

/* the fixed bit allocation parameters (ac3enc.c's bit_alloc_init) */
#define SLOW_DECAY_CODE 2
#define FAST_DECAY_CODE 1
#define SLOW_GAIN_CODE  1
#define DB_PER_BIT_CODE 3
#define FLOOR_CODE      7
#define FAST_GAIN_CODE  4
#define BANDWIDTH_CODE  36                      /* end bin 181: about 17 kHz at 48 kHz */
#define END_FREQ        (BANDWIDTH_CODE * 3 + 73)
#define LFE_END         7                       /* the LFE's coefficients: always 7 */
#define EXP_DIFF_THRESHOLD 500

static inline int imax(int a, int b) { return a > b ? a : b; }
static inline int imin(int a, int b) { return a < b ? a : b; }

/* ---------------------------------------------------------------- state */
static int fscod, frmsizecod, frame_bytes, inited_ok;
static int nfch = 2, lfe_on = 0, nch = 2, acmod = 2;   /* full-bandwidth channels, LFE: the channels in, the LFE last */
static inline int end_of(int ch) { return lfe_on && ch == nfch ? LFE_END : END_FREQ; }
static unsigned crc_inv;
static float window[BLOCK_SIZE];                       /* KBD, alpha 5 (rising half) */
static float history[CH][BLOCK_SIZE];                  /* the last block's samples */
static int16_t g_ain[BLOCKS * BLOCK_SIZE * CH];        /* input: 1536 samples a channel, interleaved (L R, or L C R Ls Rs LFE) */
static uint8_t g_aout[4096];                           /* the frame */
static int32_t fixed_coef[BLOCKS][CH][MAX_COEFS];
static uint8_t exps[BLOCKS][CH][MAX_COEFS];
static uint8_t exp_strategy[BLOCKS][CH];
static int16_t psd[BLOCKS][CH][MAX_COEFS], band_psd[BLOCKS][CH][BANDS], mask[BLOCKS][CH][BANDS];
static uint8_t bap[BLOCKS][CH][MAX_COEFS];
static int16_t qmant[BLOCKS][CH][MAX_COEFS];
static uint8_t grouped_exp[BLOCKS][CH][90];
static int snr_offset_used;

/* ---------------------------------------------------------------- math */
static double bessel_i0(double x)
{
    double sum = 1, term = 1, x2 = x * x / 4;
    int k;
    for (k = 1; k < 60; k++) { term *= x2 / ((double)k * k); sum += term; if (term < sum * 1e-17) break; }
    return sum;
}
static double ksin(double x);
static double kcos2(double x)
{
    const double PI = 3.14159265358979323846, TWO_PI = 6.28318530717958647692;
    double t, s, x2;
    int i, sign = 1;
    x = x - TWO_PI * (double)(long long)(x / TWO_PI);
    if (x < 0) x = -x;
    if (x > PI) x = TWO_PI - x;
    if (x > PI / 2) { x = PI - x; sign = -1; }
    x2 = x * x; t = 1; s = 1;
    for (i = 1; i < 14; i++) { t *= -x2 / ((2 * i - 1) * (2 * i)); s += t; }
    return sign * s;
}
static double ksin(double x) { return kcos2(x - 1.57079632679489661923); }

/* ---------------------------------------------------------------- MDCT (512 -> 256), through a 64-point complex FFT */
#define N2 256          /* coefficients */
#define NFFT 64         /* N2 / 4: the DCT-IV of 256 through a 128-point... see mdct() */
static float tw_pre_c[128], tw_pre_s[128], fft_c[64], fft_s[64];
static uint8_t bitrev[128];

static void fft128(float *re, float *im)
{
    int i, j, len, half, step;
    for (i = 0; i < 128; i++) { j = bitrev[i]; if (j > i) { float t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
    for (len = 2; len <= 128; len <<= 1) {
        half = len >> 1; step = 128 / len;
        for (i = 0; i < 128; i += len)
            for (j = 0; j < half; j++) {
                float wr = fft_c[j * step], wi = fft_s[j * step];   /* exp(-2πi j/len) */
                float xr = re[i + j + half] * wr - im[i + j + half] * wi;
                float xi = re[i + j + half] * wi + im[i + j + half] * wr;
                re[i + j + half] = re[i + j] - xr; im[i + j + half] = im[i + j] - xi;
                re[i + j] += xr; im[i + j] += xi;
            }
    }
}
/* DCT-IV of 256: X[k] = sum u[n] cos(π/256 (n + 1/2)(k + 1/2)), via a 128-point complex FFT */
static void dct4_256(const float *u, float *X)
{
    float re[128], im[128];
    int n, k;
    for (n = 0; n < 128; n++) {
        float a = u[2 * n], b = u[255 - 2 * n];
        re[n] = a * tw_pre_c[n] - b * tw_pre_s[n];
        im[n] = a * tw_pre_s[n] + b * tw_pre_c[n];
    }
    fft128(re, im);
    for (k = 0; k < 128; k++) {
        float yr = re[k] * tw_pre_c[k] - im[k] * tw_pre_s[k];
        float yi = re[k] * tw_pre_s[k] + im[k] * tw_pre_c[k];
        X[2 * k] = yr;
        X[255 - 2 * k] = -yi;
    }
}
/* MDCT: X[k] = sum_{n<512} x[n] cos(π/256 (n + 1/2 + 128)(k + 1/2)), times scale */
static void mdct512(const float *x, float *X, float scale)
{
    float u[256];
    int n;
    for (n = 0; n < 128; n++) {
        /* x = [a b c d] (128 each): u = (-c_r - d, a - b_r) */
        u[n] = -x[383 - n] - x[384 + n];
        u[128 + n] = x[n] - x[255 - n];
    }
    dct4_256(u, X);
    for (n = 0; n < 256; n++) X[n] *= scale;
}

/* ---------------------------------------------------------------- bit allocation (ac3.c, ac3dsp.c) */
static inline int calc_lowcomp1(int a, int b0, int b1, int c)
{
    if ((b0 + 256) == b1) a = c;
    else if (b0 > b1) a = imax(a - 64, 0);
    return a;
}
static inline int calc_lowcomp(int a, int b0, int b1, int bin)
{
    if (bin < 7) return calc_lowcomp1(a, b0, b1, 384);
    else if (bin < 20) return calc_lowcomp1(a, b0, b1, 320);
    return imax(a - 128, 0);
}
static void calc_psd(const uint8_t *exp, int start, int end, int16_t *p, int16_t *bpsd)
{
    int bin, band;
    for (bin = start; bin < end; bin++) p[bin] = 3072 - (exp[bin] << 7);
    bin = start; band = bin_to_band_tab[start];
    do {
        int v = p[bin++], band_end = imin(band_start_tab[band + 1], end);
        for (; bin < band_end; bin++) {
            int max = imax(v, p[bin]), adr = imin(max - ((v + p[bin] + 1) >> 1), 255);
            v = max + log_add_tab[adr];
        }
        bpsd[band++] = v;
    } while (end > band_start_tab[band]);
}
static void calc_mask(const int16_t *bpsd, int start, int end, int fast_gain, int is_lfe, int16_t *m)
{
    int16_t excite[BANDS];
    int band, band_start, band_end, begin, end1, lowcomp, fastleak = 0, slowleak = 0;
    int slow_decay = slow_decay_tab[SLOW_DECAY_CODE], fast_decay = fast_decay_tab[FAST_DECAY_CODE];
    int slow_gain = slow_gain_tab[SLOW_GAIN_CODE], db_per_bit = db_per_bit_tab[DB_PER_BIT_CODE];
    band_start = bin_to_band_tab[start];
    band_end = bin_to_band_tab[end - 1] + 1;
    lowcomp = 0;
    lowcomp = calc_lowcomp1(lowcomp, bpsd[0], bpsd[1], 384);
    excite[0] = bpsd[0] - fast_gain - lowcomp;
    lowcomp = calc_lowcomp1(lowcomp, bpsd[1], bpsd[2], 384);
    excite[1] = bpsd[1] - fast_gain - lowcomp;
    begin = 7;
    for (band = 2; band < 7; band++) {
        if (!(is_lfe && band == 6)) lowcomp = calc_lowcomp1(lowcomp, bpsd[band], bpsd[band + 1], 384);
        fastleak = bpsd[band] - fast_gain;
        slowleak = bpsd[band] - slow_gain;
        excite[band] = fastleak - lowcomp;
        if (!(is_lfe && band == 6) && bpsd[band] <= bpsd[band + 1]) { begin = band + 1; break; }
    }
    end1 = imin(band_end, 22);
    for (band = begin; band < end1; band++) {
        if (!(is_lfe && band == 6)) lowcomp = calc_lowcomp(lowcomp, bpsd[band], bpsd[band + 1], band);
        fastleak = imax(fastleak - fast_decay, bpsd[band] - fast_gain);
        slowleak = imax(slowleak - slow_decay, bpsd[band] - slow_gain);
        excite[band] = imax(fastleak - lowcomp, slowleak);
    }
    begin = 22;
    for (band = begin; band < band_end; band++) {
        fastleak = imax(fastleak - fast_decay, bpsd[band] - fast_gain);
        slowleak = imax(slowleak - slow_decay, bpsd[band] - slow_gain);
        excite[band] = imax(fastleak, slowleak);
    }
    for (band = band_start; band < band_end; band++) {
        int tmp = db_per_bit - bpsd[band];
        if (tmp > 0) excite[band] += tmp >> 2;
        m[band] = imax(hearing_threshold_tab[band][fscod], excite[band]);
    }
}
static void calc_bap(const int16_t *m, const int16_t *p, int start, int end, int snr_offset, int floor, uint8_t *b)
{
    int bin, band, band_end;
    if (snr_offset == -960) { memset(b, 0, MAX_COEFS); return; }
    bin = start; band = bin_to_band_tab[start];
    do {
        int mm = (imax(m[band] - snr_offset - floor, 0) & 0x1FE0) + floor;
        band_end = imin(band_start_tab[++band], end);
        for (; bin < band_end; bin++) {
            int address = (p[bin] - mm) >> 5;
            address = address < 0 ? 0 : address > 63 ? 63 : address;
            b[bin] = bap_tab[address];
        }
    } while (end > band_end);
}

/* ---------------------------------------------------------------- exponents (ac3enc.c) */
static int nb_groups(int strategy, int end) { int grpsize = 3 << (strategy - 1); return (end + grpsize - 4) / grpsize; }

static void encode_exponents_blk_ch(uint8_t *exp, int strategy, int end)
{
    int ng = nb_groups(strategy, end) * 3, i, k;
    if (strategy == EXP_D25) {
        for (i = 1, k = 1; i <= ng; i++) { uint8_t m = exp[k]; if (exp[k + 1] < m) m = exp[k + 1]; exp[i] = m; k += 2; }
    } else if (strategy == EXP_D45) {
        for (i = 1, k = 1; i <= ng; i++) {
            uint8_t m = exp[k];
            if (exp[k + 1] < m) m = exp[k + 1];
            if (exp[k + 2] < m) m = exp[k + 2];
            if (exp[k + 3] < m) m = exp[k + 3];
            exp[i] = m; k += 4;
        }
    }
    if (exp[0] > 15) exp[0] = 15;
    for (i = 1; i <= ng; i++) exp[i] = (uint8_t)imin(exp[i], exp[i - 1] + 2);
    i--;
    while (--i >= 0) exp[i] = (uint8_t)imin(exp[i], exp[i + 1] + 2);
    if (strategy == EXP_D25) {
        for (i = ng, k = ng * 2; i > 0; i--) { uint8_t e = exp[i]; exp[k--] = e; exp[k--] = e; }
    } else if (strategy == EXP_D45) {
        for (i = ng, k = ng * 4; i > 0; i--) { exp[k] = exp[k - 1] = exp[k - 2] = exp[k - 3] = exp[i]; k -= 4; }
    }
}

static void process_exponents(void)
{
    int blk, ch, i, blk1;
    /* extract */
    for (blk = 0; blk < BLOCKS; blk++)
        for (ch = 0; ch < nch; ch++)
            for (i = 0; i < MAX_COEFS; i++) {
                int v = fixed_coef[blk][ch][i], e = 24;
                if (v < 0) v = -v;
                if (v) { e = 23; while (v >= 2) { v >>= 1; e--; } }
                exps[blk][ch][i] = (uint8_t)e;
            }
    /* strategy: new in block 0, then reused while they stay close (ac3enc.c's compute_exp_strategy) */
    for (ch = 0; ch < nfch; ch++) {
        exp_strategy[0][ch] = EXP_D15;
        for (blk = 1; blk < BLOCKS; blk++) {
            int diff = 0;
            for (i = 0; i < END_FREQ; i++) { int d = exps[blk][ch][i] - exps[blk - 1][ch][i]; diff += d < 0 ? -d : d; }
            exp_strategy[blk][ch] = diff > EXP_DIFF_THRESHOLD ? EXP_D15 : EXP_REUSE;
        }
        /* the new ones: coarser when they're sent often (ac3enc.c's exp_strategy_reuse_tab, simplified) */
        for (blk = 0; blk < BLOCKS; blk++) {
            int n = 1;
            if (exp_strategy[blk][ch] == EXP_REUSE) continue;
            for (blk1 = blk + 1; blk1 < BLOCKS && exp_strategy[blk1][ch] == EXP_REUSE; blk1++) n++;
            exp_strategy[blk][ch] = n >= 3 ? EXP_D15 : EXP_D25;
        }
    }
    if (lfe_on) {   /* the LFE: D15 once a frame (ac3enc.c) */
        exp_strategy[0][nfch] = EXP_D15;
        for (blk = 1; blk < BLOCKS; blk++) exp_strategy[blk][nfch] = EXP_REUSE;
    }
    /* encode: a reused set is the smallest over the blocks it serves (no mantissa overflows) */
    for (ch = 0; ch < nch; ch++) {
        blk = 0;
        while (blk < BLOCKS) {
            blk1 = blk + 1;
            while (blk1 < BLOCKS && exp_strategy[blk1][ch] == EXP_REUSE) {
                for (i = 0; i < MAX_COEFS; i++) if (exps[blk1][ch][i] < exps[blk][ch][i]) exps[blk][ch][i] = exps[blk1][ch][i];
                blk1++;
            }
            encode_exponents_blk_ch(exps[blk][ch], exp_strategy[blk][ch], end_of(ch));
            for (i = blk + 1; i < blk1; i++) memcpy(exps[i][ch], exps[blk][ch], MAX_COEFS);
            blk = blk1;
        }
    }
    /* group */
    for (blk = 0; blk < BLOCKS; blk++)
        for (ch = 0; ch < nch; ch++) {
            int st = exp_strategy[blk][ch], gs, ng, e1, e0, d0, d1, d2;
            const uint8_t *p;
            if (st == EXP_REUSE) continue;
            gs = st + (st == EXP_D45);
            ng = nb_groups(st, end_of(ch));
            p = exps[blk][ch];
            e1 = *p++;
            grouped_exp[blk][ch][0] = (uint8_t)e1;
            for (i = 1; i <= ng; i++) {
                e0 = e1; e1 = p[0]; p += gs; d0 = e1 - e0 + 2;
                e0 = e1; e1 = p[0]; p += gs; d1 = e1 - e0 + 2;
                e0 = e1; e1 = p[0]; p += gs; d2 = e1 - e0 + 2;
                grouped_exp[blk][ch][i] = (uint8_t)((d0 * 5 + d1) * 5 + d2);
            }
        }
}

/* ---------------------------------------------------------------- bit counting and the search */
static int side_bits(void)
{
    int bits = 16 + 16 + 2 + 6 + 5 + 3 + 3, blk, ch;   /* syncinfo; bsid, bsmod, acmod */
    if ((acmod & 1) && acmod != 1) bits += 2;          /* cmixlev */
    if (acmod & 4) bits += 2;                          /* surmixlev */
    if (acmod == 2) bits += 2;                         /* dsurmod */
    bits += 1 + 5 + 1 + 1 + 1 + 1 + 1 + 1 + 1 + 1;   /* lfeon, dialnorm, compre, langcode, audprodie, copyrightb, origbs, timecod1e, timecod2e, addbsie */
    for (blk = 0; blk < BLOCKS; blk++) {
        bits += nfch + nfch + 1;                   /* blksw, dithflag, dynrnge */
        bits += 1 + (blk == 0);                    /* cplstre (+ cplinu) */
        if (acmod == 2) bits += 1 + (blk == 0 ? 4 : 0);   /* rematstr (+ 4 flags) */
        bits += 2 * nfch + lfe_on;                 /* chexpstr, lfeexpstr */
        for (ch = 0; ch < nch; ch++) {
            int lfe = lfe_on && ch == nfch;
            if (exp_strategy[blk][ch] == EXP_REUSE) continue;
            bits += (lfe ? 0 : 6) + 4 + 7 * nb_groups(exp_strategy[blk][ch], end_of(ch)) + (lfe ? 0 : 2);   /* chbwcod, exps, gainrng */
        }
        bits += 1 + (blk == 0 ? 11 : 0);           /* baie */
        bits += 1 + (blk == 0 ? 6 + nch * 7 : 0);  /* snroffste */
        bits += 1 + 1;                             /* deltbaie, skiple */
    }
    return bits + 1 + 16;                          /* crcrsv, crc2 */
}
static void masking(void)
{
    int blk, ch;
    for (blk = 0; blk < BLOCKS; blk++)
        for (ch = 0; ch < nch; ch++)
            if (exp_strategy[blk][ch] != EXP_REUSE) {
                calc_psd(exps[blk][ch], 0, end_of(ch), psd[blk][ch], band_psd[blk][ch]);
                calc_mask(band_psd[blk][ch], 0, end_of(ch), fast_gain_tab[FAST_GAIN_CODE], lfe_on && ch == nfch, mask[blk][ch]);
            }
}
static int run_bit_alloc(int snr_offset)
{
    int blk, ch, i, bits = 0, so = (snr_offset - 240) * 4;
    for (blk = 0; blk < BLOCKS; blk++) {
        int cnt[16];
        for (i = 0; i < 16; i++) cnt[i] = 0;
        cnt[1] = cnt[2] = 2; cnt[4] = 1;   /* (padding to whole groups) */
        for (ch = 0; ch < nch; ch++) {
            int end = end_of(ch);
            if (exp_strategy[blk][ch] != EXP_REUSE) calc_bap(mask[blk][ch], psd[blk][ch], 0, end, so, floor_tab[FLOOR_CODE], bap[blk][ch]);
            else memcpy(bap[blk][ch], bap[blk - 1][ch], MAX_COEFS);
            for (i = 0; i < end; i++) cnt[bap[blk][ch][i]]++;
        }
        bits += (cnt[1] / 3) * 5 + ((cnt[2] / 3) + (cnt[4] >> 1)) * 7 + cnt[3] * 3;
        for (i = 5; i < 16; i++) bits += cnt[i] * bap_bits[i];
    }
    return bits;
}
static int bit_allocation(void)
{
    int left = 8 * frame_bytes - side_bits(), snr = 0, step;
    if (left < 0) return -1;
    masking();
    if (run_bit_alloc(0) > left) return -1;
    for (step = 512; step > 0; step >>= 1)
        if (snr + step <= 1023 && run_bit_alloc(snr + step) <= left) snr += step;
    run_bit_alloc(snr);
    snr_offset_used = snr;
    return 0;
}

/* ---------------------------------------------------------------- mantissas */
static inline int sym_quant(int c, int e, int levels) { return (((levels * c) >> (24 - e)) + levels) >> 1; }
static inline int asym_quant(int c, int e, int qbits)
{
    int m;
    c = (((c * (1 << e)) >> (24 - qbits)) + 1) >> 1;
    m = 1 << (qbits - 1);
    if (c >= m) c = m - 1;
    if (c < -m) c = -m;
    return c;
}
static void quantize(void)
{
    int blk, ch, i;
    for (blk = 0; blk < BLOCKS; blk++) {
        int16_t *q1 = 0, *q2 = 0, *q4 = 0;
        int m1 = 0, m2 = 0, m4 = 0;
        for (ch = 0; ch < nch; ch++) {
            int end = end_of(ch);
            for (i = 0; i < end; i++) {
                int c = fixed_coef[blk][ch][i], e = exps[blk][ch][i], v = bap[blk][ch][i];
                int16_t *q = &qmant[blk][ch][i];
                /* (e is at most 24: a 64-bit product keeps the shift exact) */
                switch (v) {
                case 0: break;
                case 1: v = (int)((((int64_t)3 * c) >> (24 - e)) + 3) >> 1;
                    if (m1 == 0) { q1 = q; v = 9 * v; m1 = 1; } else if (m1 == 1) { *q1 += 3 * v; m1 = 2; v = 128; } else { *q1 += v; m1 = 0; v = 128; }
                    break;
                case 2: v = (int)((((int64_t)5 * c) >> (24 - e)) + 5) >> 1;
                    if (m2 == 0) { q2 = q; v = 25 * v; m2 = 1; } else if (m2 == 1) { *q2 += 5 * v; m2 = 2; v = 128; } else { *q2 += v; m2 = 0; v = 128; }
                    break;
                case 3: v = sym_quant(c, e, 7); break;
                case 4: v = (int)((((int64_t)11 * c) >> (24 - e)) + 11) >> 1;
                    if (m4 == 0) { q4 = q; v = 11 * v; m4 = 1; } else { *q4 += v; m4 = 0; v = 128; }
                    break;
                case 5: v = sym_quant(c, e, 15); break;
                case 14: v = asym_quant(c, e, 14); break;
                case 15: v = asym_quant(c, e, 16); break;
                default: v = asym_quant(c, e, v - 1); break;
                }
                *q = (int16_t)v;
            }
        }
    }
}

/* ---------------------------------------------------------------- the bitstream */
static uint8_t *pb_buf; static int pb_bits, pb_max;
static void put_bits(int n, unsigned v)
{
    int i;
    for (i = n - 1; i >= 0; i--) {
        if (pb_bits < pb_max) {
            int byte = pb_bits >> 3, bit = 7 - (pb_bits & 7);
            if ((v >> i) & 1) pb_buf[byte] |= (uint8_t)(1 << bit);
        }
        pb_bits++;
    }
}
static void put_sbits(int n, int v) { put_bits(n, (unsigned)v & ((1u << n) - 1)); }

static unsigned crc16(unsigned crc, const uint8_t *p, int len)
{
    int i;
    while (len--) {
        crc ^= (unsigned)*p++ << 8;
        for (i = 0; i < 8; i++) crc = (crc & 0x8000) ? ((crc << 1) ^ 0x8005) : (crc << 1);
        crc &= 0xffff;
    }
    return crc;
}
static unsigned mul_poly(unsigned a, unsigned b, unsigned poly)
{
    unsigned c = 0;
    while (a) { if (a & 1) c ^= b; a >>= 1; b <<= 1; if (b & (1 << 16)) b ^= poly; }
    return c;
}
static unsigned pow_poly(unsigned a, unsigned n, unsigned poly)
{
    unsigned r = 1;
    while (n) { if (n & 1) r = mul_poly(r, a, poly); a = mul_poly(a, a, poly); n >>= 1; }
    return r;
}

static void output_frame(void)
{
    int blk, ch, i, fs58;
    unsigned crc1, crc2;
    memset(g_aout, 0, frame_bytes);
    pb_buf = g_aout; pb_bits = 0; pb_max = frame_bytes * 8;
    put_bits(16, 0x0b77); put_bits(16, 0); put_bits(2, fscod); put_bits(6, frmsizecod);
    put_bits(5, 8); put_bits(3, 0); put_bits(3, acmod);   /* bsid 8, main audio, 2/0 or 3/2 */
    if ((acmod & 1) && acmod != 1) put_bits(2, 0);     /* cmixlev: -3 dB */
    if (acmod & 4) put_bits(2, 0);                     /* surmixlev: -3 dB */
    if (acmod == 2) put_bits(2, 0);                    /* dsurmod: not indicated */
    put_bits(1, lfe_on);                               /* lfeon */
    put_bits(5, 31);                                   /* dialnorm -31 dB: played as it is */
    put_bits(1, 0); put_bits(1, 0); put_bits(1, 0);   /* compre, langcode, audprodie */
    put_bits(1, 0); put_bits(1, 1);                    /* copyrightb, origbs */
    put_bits(1, 0); put_bits(1, 0); put_bits(1, 0);   /* timecod1e, timecod2e, addbsie */
    for (blk = 0; blk < BLOCKS; blk++) {
        for (ch = 0; ch < nfch; ch++) put_bits(1, 0);  /* blksw */
        for (ch = 0; ch < nfch; ch++) put_bits(1, 1);  /* dithflag */
        put_bits(1, 0);                                /* dynrnge */
        put_bits(1, blk == 0);                         /* cplstre */
        if (blk == 0) put_bits(1, 0);                  /* cplinu */
        if (acmod == 2) {
            put_bits(1, blk == 0);                     /* rematstr */
            if (blk == 0) put_bits(4, 0);              /* rematflg: none */
        }
        for (ch = 0; ch < nfch; ch++) put_bits(2, exp_strategy[blk][ch]);
        if (lfe_on) put_bits(1, exp_strategy[blk][nfch] != EXP_REUSE);   /* lfeexpstr */
        for (ch = 0; ch < nfch; ch++) if (exp_strategy[blk][ch] != EXP_REUSE) put_bits(6, BANDWIDTH_CODE);
        for (ch = 0; ch < nch; ch++) {
            int ng;
            if (exp_strategy[blk][ch] == EXP_REUSE) continue;
            put_bits(4, grouped_exp[blk][ch][0]);
            ng = nb_groups(exp_strategy[blk][ch], end_of(ch));
            for (i = 1; i <= ng; i++) put_bits(7, grouped_exp[blk][ch][i]);
            if (!(lfe_on && ch == nfch)) put_bits(2, 0);   /* gainrng */
        }
        put_bits(1, blk == 0);                         /* baie */
        if (blk == 0) { put_bits(2, SLOW_DECAY_CODE); put_bits(2, FAST_DECAY_CODE); put_bits(2, SLOW_GAIN_CODE); put_bits(2, DB_PER_BIT_CODE); put_bits(3, FLOOR_CODE); }
        put_bits(1, blk == 0);                         /* snroffste */
        if (blk == 0) {
            put_bits(6, snr_offset_used >> 4);
            for (ch = 0; ch < nch; ch++) { put_bits(4, snr_offset_used & 15); put_bits(3, FAST_GAIN_CODE); }
        }
        put_bits(1, 0); put_bits(1, 0);                /* deltbaie, skiple */
        for (ch = 0; ch < nch; ch++)
            for (i = 0; i < end_of(ch); i++) {
                int q = qmant[blk][ch][i], b = bap[blk][ch][i];
                switch (b) {
                case 0: break;
                case 1: if (q != 128) put_bits(5, q); break;
                case 2: if (q != 128) put_bits(7, q); break;
                case 3: put_sbits(3, q); break;
                case 4: if (q != 128) put_bits(7, q); break;
                case 14: put_sbits(14, q); break;
                case 15: put_sbits(16, q); break;
                default: put_sbits(b - 1, q); break;
                }
            }
    }
    /* the CRCs (ac3enc.c's output_frame_end): crc1 over the first 5/8, crc2 over the whole */
    fs58 = ((frame_bytes >> 2) + (frame_bytes >> 4)) << 1;
    crc1 = crc16(0, g_aout + 4, fs58 - 4);
    crc1 = mul_poly(crc_inv, crc1, CRC16_POLY);
    g_aout[2] = (uint8_t)(crc1 >> 8); g_aout[3] = (uint8_t)crc1;
    crc2 = crc16(0, g_aout + fs58, frame_bytes - fs58 - 2);
    if (crc2 == 0x0B77) { g_aout[frame_bytes - 3] ^= 1; crc2 = crc16(0, g_aout + fs58, frame_bytes - fs58 - 2); }
    g_aout[frame_bytes - 2] = (uint8_t)(crc2 >> 8); g_aout[frame_bytes - 1] = (uint8_t)crc2;
}

/* ---------------------------------------------------------------- the module's interface */
EXPORT int16_t *ac3_in(void) { return g_ain; }
EXPORT uint8_t *ac3_out(void) { return g_aout; }
EXPORT void ac3_reset(void) { memset(history, 0, sizeof(history)); }

/* rate: 48000, 44100 or 32000; kbps: one of AC-3's (192 for stereo, 448 for 5.1); channels: 2
 * (L R) or 6 (L C R Ls Rs LFE). The frame's size in bytes, or < 0. */
EXPORT int ac3_init_ch(int rate, int kbps, int channels)
{
    int i, j, b, fs58;
    if (channels != 2 && channels != 6) return -3;
    nch = channels; lfe_on = channels == 6; nfch = nch - lfe_on; acmod = channels == 6 ? 7 : 2;
    double kaiser[BLOCK_SIZE + 1], sum = 0, acc = 0, PI = 3.14159265358979323846;
    fscod = rate == 48000 ? 0 : rate == 44100 ? 1 : rate == 32000 ? 2 : -1;
    if (fscod < 0) return -1;
    for (b = 0; b < 19 && bitrate_tab[b] != kbps; b++) {}
    if (b == 19) return -2;
    frmsizecod = b * 2;
    frame_bytes = frame_size_tab[frmsizecod][fscod] * 2;
    fs58 = ((frame_bytes >> 2) + (frame_bytes >> 4)) << 1;
    crc_inv = pow_poly(CRC16_POLY >> 1, 8 * fs58 - 16, CRC16_POLY);
    for (b = 0, i = 0; b < BANDS; b++) for (; i < band_start_tab[b + 1] && i < 253; i++) bin_to_band_tab[i] = (uint8_t)b;
    /* KBD window, alpha 5 (A/52 7.9.4.1) */
    for (i = 0; i <= BLOCK_SIZE; i++) {
        double t = 2.0 * i / BLOCK_SIZE - 1.0, r = 1.0 - t * t;
        kaiser[i] = bessel_i0(PI * 5.0 * __builtin_sqrt(r < 0 ? 0 : r));
        sum += kaiser[i];
    }
    for (i = 0; i < BLOCK_SIZE; i++) { acc += kaiser[i]; window[i] = (float)__builtin_sqrt(acc / sum); }
    /* FFT twiddles, bit reversal; the DCT-IV's pre/post rotation */
    for (i = 0; i < 64; i++) { fft_c[i] = (float)kcos2(2 * PI * i / 128); fft_s[i] = (float)-ksin(2 * PI * i / 128); }
    for (i = 0; i < 128; i++) { int r = 0; for (j = 0; j < 7; j++) if (i & (1 << j)) r |= 1 << (6 - j); bitrev[i] = (uint8_t)r; }
    for (i = 0; i < 128; i++) { double a = -PI * (i + 0.25) / 256; tw_pre_c[i] = (float)kcos2(a); tw_pre_s[i] = (float)ksin(a); }
    ac3_reset();
    inited_ok = 1;
    return frame_bytes;
}
EXPORT int ac3_init(int rate, int kbps) { return ac3_init_ch(rate, kbps, 2); }

/* 1536 samples a channel at ac3_in() (interleaved) -> one frame at ac3_out(); its size in bytes, or < 0. */
EXPORT int ac3_encode(void)
{
    float in[WIN_SIZE], X[MAX_COEFS];
    int blk, ch, i;
    if (!inited_ok) return -1;
    for (ch = 0; ch < nch; ch++)
        for (blk = 0; blk < BLOCKS; blk++) {
            for (i = 0; i < BLOCK_SIZE; i++) in[i] = history[ch][i] * window[i];
            for (i = 0; i < BLOCK_SIZE; i++) {
                float v = g_ain[((blk * BLOCK_SIZE) + i) * nch + ch] * (1.0f / 32768.0f);
                history[ch][i] = v;
                in[BLOCK_SIZE + i] = v * window[BLOCK_SIZE - 1 - i];
            }
            mdct512(in, X, -2.0f / WIN_SIZE);
            for (i = 0; i < MAX_COEFS; i++) {
                float c = X[i] * 16777216.0f;
                int v = (int)(c < 0 ? c - 0.5f : c + 0.5f);
                if (v > 16777215) v = 16777215;
                if (v < -16777215) v = -16777215;
                fixed_coef[blk][ch][i] = i < end_of(ch) ? v : 0;
            }
        }
    process_exponents();
    if (bit_allocation() < 0) return -3;
    quantize();
    output_frame();
    return frame_bytes;
}

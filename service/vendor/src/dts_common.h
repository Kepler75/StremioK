/*
 * StremioK's DTS → PCM / AC-3 converter (service/vendor): shared definitions.
 *
 * Built freestanding (no libc) for WebAssembly: see build.sh. The DTS core decoder is derived
 * from FFmpeg's (libavcodec/dca_core.c, dcadsp.c, synth_filter.c, dcaadpcm.h, dcamath.h),
 * so this module is under the GNU Lesser General Public License 2.1 or later, as FFmpeg is
 * (see service/vendor/COPYING.LGPL). The rest of StremioK stays MIT: the module is a separate file
 * that can be rebuilt from these sources and swapped.
 *
 * This library is free software; you can redistribute it and/or modify it under the terms of
 * the GNU Lesser General Public License as published by the Free Software Foundation; either
 * version 2.1 of the License, or (at your option) any later version.
 *
 * This library is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY;
 * without even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.
 * See the GNU Lesser General Public License for more details.
 */
#ifndef STREMIOK_DTS_COMMON_H
#define STREMIOK_DTS_COMMON_H

typedef signed char int8_t;
typedef unsigned char uint8_t;
typedef short int16_t;
typedef unsigned short uint16_t;
typedef int int32_t;
typedef unsigned int uint32_t;
typedef long long int64_t;
typedef unsigned long long uint64_t;

#define DECLARE_ALIGNED(n, t, v) t __attribute__((aligned(n))) v
#define FF_ARRAY_ELEMS(a) (sizeof(a) / sizeof((a)[0]))

#define DCA_CODE_BOOKS          10
#define DCA_ADPCM_COEFFS        4
#define DCA_ADPCM_VQCODEBOOK_SZ 4096

extern const uint32_t ff_dca_bit_rates[32];
extern const uint8_t  ff_dca_channels[16];
extern const uint8_t  ff_dca_quant_index_sel_nbits[DCA_CODE_BOOKS];
extern const uint8_t  ff_dca_quant_index_group_size[DCA_CODE_BOOKS];
extern const int16_t  ff_dca_adpcm_vb[DCA_ADPCM_VQCODEBOOK_SZ][DCA_ADPCM_COEFFS];
extern const uint32_t ff_dca_scale_factor_quant6[64];
extern const uint32_t ff_dca_scale_factor_quant7[128];
extern const uint32_t ff_dca_joint_scale_factors[129];
extern const uint32_t ff_dca_scale_factor_adj[4];
extern const uint32_t ff_dca_quant_levels[32];
extern const uint32_t ff_dca_lossy_quant[32];
extern const uint32_t ff_dca_lossless_quant[32];
extern const int8_t   ff_dca_high_freq_vq[1024][32];
extern const float    ff_dca_fir_32bands_perfect[512];
extern const float    ff_dca_fir_32bands_nonperfect[512];
extern const float    ff_dca_lfe_fir_64[256];
extern const float    ff_dca_lfe_fir_128[256];
extern const uint8_t  ff_dca_vlc_src_tables[][2];

/* (freestanding: the compiler may still emit these for struct copies and loops) */
void *memset(void *d, int c, unsigned long n);
void *memcpy(void *d, const void *s, unsigned long n);

#define EXPORT __attribute__((visibility("default")))

#endif

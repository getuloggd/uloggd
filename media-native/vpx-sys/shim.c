/*
 * The four calls the Rust side makes into libvpx, so that no libvpx struct
 * layout or ABI macro has to be mirrored in Rust: open a VP9 decoder (one
 * thread, no post-processing), decode one packet, read the images it shows,
 * close it. Image planes stay owned by libvpx and are valid until the next
 * decode or the close.
 */
#include <stddef.h>
#include <stdint.h>
#include <stdlib.h>

#include "vpx/vp8dx.h"
#include "vpx/vpx_decoder.h"

typedef struct {
  vpx_codec_ctx_t codec;
  vpx_codec_iter_t iter;
} uloggd_vp9;

typedef struct {
  unsigned int width;
  unsigned int height;
  unsigned int format;
  unsigned int bit_depth;
  int color_space;
  int full_range;
  const uint8_t *planes[3];
  int strides[3];
} uloggd_vp9_image;

void *uloggd_vp9_open(void) {
  uloggd_vp9 *decoder = (uloggd_vp9 *)calloc(1, sizeof(uloggd_vp9));
  vpx_codec_dec_cfg_t cfg = { 1, 0, 0 };
  if (!decoder) return NULL;
  if (vpx_codec_dec_init(&decoder->codec, vpx_codec_vp9_dx(), &cfg, 0) != VPX_CODEC_OK) {
    free(decoder);
    return NULL;
  }
  return decoder;
}

int uloggd_vp9_decode(void *handle, const uint8_t *data, size_t size) {
  uloggd_vp9 *decoder = (uloggd_vp9 *)handle;
  decoder->iter = NULL;
  return (int)vpx_codec_decode(&decoder->codec, data, (unsigned int)size, NULL, 0);
}

int uloggd_vp9_next_image(void *handle, uloggd_vp9_image *out) {
  uloggd_vp9 *decoder = (uloggd_vp9 *)handle;
  vpx_image_t *image = vpx_codec_get_frame(&decoder->codec, &decoder->iter);
  if (!image) return 0;
  out->width = image->d_w;
  out->height = image->d_h;
  out->format = (unsigned int)image->fmt;
  out->bit_depth = image->bit_depth;
  out->color_space = (int)image->cs;
  out->full_range = image->range == VPX_CR_FULL_RANGE;
  out->planes[0] = image->planes[VPX_PLANE_Y];
  out->planes[1] = image->planes[VPX_PLANE_U];
  out->planes[2] = image->planes[VPX_PLANE_V];
  out->strides[0] = image->stride[VPX_PLANE_Y];
  out->strides[1] = image->stride[VPX_PLANE_U];
  out->strides[2] = image->stride[VPX_PLANE_V];
  return 1;
}

void uloggd_vp9_close(void *handle) {
  uloggd_vp9 *decoder = (uloggd_vp9 *)handle;
  if (!decoder) return;
  vpx_codec_destroy(&decoder->codec);
  free(decoder);
}

/* VPX_IMG_FMT_I420, for the Rust side to compare against. */
unsigned int uloggd_vp9_i420(void) { return (unsigned int)VPX_IMG_FMT_I420; }

#!/usr/bin/env bash
# Refreshes media-native/vpx-sys/libvpx: the part of libvpx that decodes VP9,
# in plain C (no assembly, no SIMD), with the headers configure and make
# would have generated. build.rs compiles what this leaves there, so the
# build needs no perl, no make, no nasm and no network.
#
#   bash media-native/vpx-sys/vendor-libvpx.sh [tag]
#
# Needs git, perl (Git for Windows has both) and zig, which the Linux cross
# build already installs (scripts/local/common.ps1, Install-CrossToolchain).
# zig is only the C compiler configure probes and the dependency scanner
# below: what it compiles here is thrown away.
set -euo pipefail

tag="${1:-v1.17.0}"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
root="$(cd "${here}/../.." && pwd)"
out="${here}/libvpx"
work="$(mktemp -d)"
trap 'rm -rf "${work}"' EXIT

python="${root}/.migration-artifacts/tools/cross-venv/Scripts/python.exe"
[ -x "${python}" ] || python="${root}/.migration-artifacts/tools/cross-venv/bin/python"
if [ ! -x "${python}" ]; then
  echo "vendor-libvpx: zig is missing; run the Linux cross build once (npm run media:native:build -- --linux)" >&2
  exit 1
fi
cat > "${work}/zcc" <<EOF
#!/bin/sh
exec "${python}" -m ziglang cc -target x86_64-linux-gnu.2.17 "\$@"
EOF
cat > "${work}/zar" <<EOF
#!/bin/sh
exec "${python}" -m ziglang ar "\$@"
EOF
chmod +x "${work}/zcc" "${work}/zar"

git -c core.autocrlf=false -c advice.detachedHead=false clone --quiet --depth 1 --branch "${tag}" \
  https://github.com/webmproject/libvpx "${work}/src"
commit="$(git -C "${work}/src" rev-parse HEAD)"

# The decoder only: VP9 profile 0 (8-bit), one thread, no post-processing,
# and a frame size limit that refuses anything larger than a clip may be
# before any memory is allocated for it.
flags="--target=generic-gnu --disable-vp8 --disable-vp9-encoder --enable-vp9-decoder \
--disable-examples --disable-tools --disable-docs --disable-unit-tests \
--disable-postproc --disable-vp9-postproc --disable-multithread --disable-vp9-highbitdepth \
--disable-webm-io --disable-libyuv --disable-install-bins --disable-install-libs \
--size-limit=1920x1920"
mkdir -p "${work}/build"
(cd "${work}/build" && CC="${work}/zcc" LD="${work}/zcc" AR="${work}/zar" \
  "${work}/src/configure" ${flags} >/dev/null)

config="${work}/build/libs-generic-gnu.mk"
mkdir -p "${work}/gen"
perl "${work}/src/build/make/rtcd.pl" --arch=generic --sym=vp9_rtcd --config="${config}" \
  "${work}/src/vp9/common/vp9_rtcd_defs.pl" > "${work}/gen/vp9_rtcd.h"
perl "${work}/src/build/make/rtcd.pl" --arch=generic --sym=vpx_dsp_rtcd --config="${config}" \
  "${work}/src/vpx_dsp/vpx_dsp_rtcd_defs.pl" > "${work}/gen/vpx_dsp_rtcd.h"
perl "${work}/src/build/make/rtcd.pl" --arch=generic --sym=vpx_scale_rtcd --config="${config}" \
  "${work}/src/vpx_scale/vpx_scale_rtcd.pl" > "${work}/gen/vpx_scale_rtcd.h"
sh "${work}/src/build/make/version.sh" "${work}/src" "${work}/gen/vpx_version.h"
cp "${work}/build/vpx_config.c" "${work}/gen/vpx_config.c"
# configure answered for Linux; MSVC has neither header. With multithreading
# off they only choose which threading header vpx_pthread.h would include.
perl -pe 's/^#define HAVE_PTHREAD_H 1$/#ifdef _WIN32\n#define HAVE_PTHREAD_H 0\n#define HAVE_UNISTD_H 0\n#else\n#define HAVE_PTHREAD_H 1\n#define HAVE_UNISTD_H 1\n#endif/; $_ = "" if /^#define HAVE_UNISTD_H 1$/' \
  "${work}/build/vpx_config.h" > "${work}/gen/vpx_config.h"

# The sources libs.mk would compile for that configuration (vp9_common.mk,
# vp9dx.mk, vpx_dsp.mk, vpx_codec.mk, vpx_mem.mk, vpx_scale.mk, vpx_util.mk),
# less the encoder-only and debugging files nothing in the decoder calls.
sources="vpx/src/vpx_codec.c vpx/src/vpx_decoder.c vpx/src/vpx_image.c
vpx_mem/vpx_mem.c
vpx_scale/generic/yv12config.c vpx_scale/generic/yv12extend.c vpx_scale/vpx_scale_rtcd.c
vpx_dsp/prob.c vpx_dsp/bitreader.c vpx_dsp/bitreader_buffer.c vpx_dsp/intrapred.c
vpx_dsp/vpx_convolve.c vpx_dsp/loopfilter.c vpx_dsp/inv_txfm.c vpx_dsp/vpx_dsp_rtcd.c
vpx_util/vpx_thread.c
vp9/vp9_iface_common.c vp9/vp9_dx_iface.c
vp9/common/vp9_alloccommon.c vp9/common/vp9_blockd.c vp9/common/vp9_common_data.c
vp9/common/vp9_entropy.c vp9/common/vp9_entropymode.c vp9/common/vp9_entropymv.c
vp9/common/vp9_filter.c vp9/common/vp9_frame_buffers.c vp9/common/vp9_idct.c
vp9/common/vp9_loopfilter.c vp9/common/vp9_mvref_common.c vp9/common/vp9_pred_common.c
vp9/common/vp9_quant_common.c vp9/common/vp9_reconinter.c vp9/common/vp9_reconintra.c
vp9/common/vp9_rtcd.c vp9/common/vp9_scale.c vp9/common/vp9_scan.c
vp9/common/vp9_seg_common.c vp9/common/vp9_thread_common.c vp9/common/vp9_tile_common.c
vp9/decoder/vp9_decodemv.c vp9/decoder/vp9_decodeframe.c vp9/decoder/vp9_detokenize.c
vp9/decoder/vp9_decoder.c vp9/decoder/vp9_dsubexp.c vp9/decoder/vp9_job_queue.c
vpx/vp8dx.h vpx/vpx_decoder.h"

# Every libvpx header those sources include, as Linux and as Windows see
# them (a header behind #ifdef _WIN32 counts too).
: > "${work}/deps"
cd "${work}/src"
for file in ${sources}; do
  case "${file}" in *.h) echo "${file}" >> "${work}/deps"; continue ;; esac
  for target in x86_64-linux-gnu x86_64-windows-gnu; do
    # -MM leaves system headers out; what remains is relative to src/ or
    # names a generated header in ../gen.
    "${python}" -m ziglang cc -target "${target}" -MM -I../gen -I. "${file}" |
      sed -e 's/^[^:]*://' -e 's/\\$//' | tr ' ' '\n' | grep -E '\.(h|c)$' |
      grep -v '^\.\./gen/' >> "${work}/deps"
  done
done
cd - >/dev/null

rm -rf "${out}"
mkdir -p "${out}/config"
(cd "${work}/src" && sort -u "${work}/deps" | xargs realpath -m --relative-to=. | sort -u) |
  while read -r rel; do
    mkdir -p "${out}/$(dirname "${rel}")"
    cp "${work}/src/${rel}" "${out}/${rel}"
  done
cp "${work}/gen/"* "${out}/config/"
cp "${work}/src/LICENSE" "${work}/src/PATENTS" "${work}/src/AUTHORS" "${out}/"
{
  echo "libvpx ${tag} (${commit}), https://github.com/webmproject/libvpx"
  echo "configure ${flags}" | tr -s ' '
  echo "vendored by media-native/vpx-sys/vendor-libvpx.sh"
} > "${out}/VERSION"
echo "vendor-libvpx: libvpx ${tag} in ${out} ($(find "${out}" -type f | wc -l) files, $(du -sh "${out}" | cut -f1))"

//! libvpx's VP9 decoder through shim.c: open, decode one packet, read the
//! images it shows, close. Nothing else of libvpx is reachable from Rust.

use std::ffi::c_void;
use std::marker::PhantomData;
use std::ptr::NonNull;

#[repr(C)]
#[derive(Clone, Copy)]
struct RawImage {
    width: u32,
    height: u32,
    format: u32,
    bit_depth: u32,
    color_space: i32,
    full_range: i32,
    planes: [*const u8; 3],
    strides: [i32; 3],
}

extern "C" {
    fn uloggd_vp9_open() -> *mut c_void;
    fn uloggd_vp9_decode(decoder: *mut c_void, data: *const u8, size: usize) -> i32;
    fn uloggd_vp9_next_image(decoder: *mut c_void, image: *mut RawImage) -> i32;
    fn uloggd_vp9_close(decoder: *mut c_void);
    fn uloggd_vp9_i420() -> u32;
}

/// libvpx's `vpx_color_space_t`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ColorSpace {
    Unknown,
    Bt601,
    Bt709,
    Smpte170,
    Smpte240,
    Bt2020,
    Srgb,
}

/// A decoded 8-bit 4:2:0 picture, borrowed from the decoder until the next
/// call on it.
pub struct Image<'a> {
    pub width: u32,
    pub height: u32,
    pub color_space: ColorSpace,
    pub full_range: bool,
    pub y: &'a [u8],
    pub u: &'a [u8],
    pub v: &'a [u8],
    pub y_stride: usize,
    pub uv_stride: usize,
    _decoder: PhantomData<&'a mut Decoder>,
}

#[derive(Debug)]
pub enum DecodeError {
    /// The decoder could not be created (out of memory).
    Open,
    /// libvpx refused the packet; the number is its `vpx_codec_err_t`.
    Packet(i32),
    /// A format other than 8-bit I420, which a profile 0 stream never has.
    Format,
}

pub struct Decoder {
    raw: NonNull<c_void>,
}

// The decoder is used by one thread at a time; libvpx keeps no thread-local
// state for it.
unsafe impl Send for Decoder {}

impl Decoder {
    pub fn new() -> Result<Self, DecodeError> {
        // SAFETY: no arguments; a null result is checked.
        let raw = unsafe { uloggd_vp9_open() };
        NonNull::new(raw)
            .map(|raw| Decoder { raw })
            .ok_or(DecodeError::Open)
    }

    /// Decodes one packet (a frame or a superframe) and returns the last
    /// image it shows, if any.
    pub fn decode(&mut self, packet: &[u8]) -> Result<Option<Image<'_>>, DecodeError> {
        // SAFETY: the decoder is live, and libvpx reads `packet` only during
        // the call.
        let status = unsafe { uloggd_vp9_decode(self.raw.as_ptr(), packet.as_ptr(), packet.len()) };
        if status != 0 {
            return Err(DecodeError::Packet(status));
        }
        let mut last: Option<RawImage> = None;
        loop {
            let mut image = RawImage {
                width: 0,
                height: 0,
                format: 0,
                bit_depth: 0,
                color_space: 0,
                full_range: 0,
                planes: [std::ptr::null(); 3],
                strides: [0; 3],
            };
            // SAFETY: the decoder is live and `image` is a valid out pointer.
            if unsafe { uloggd_vp9_next_image(self.raw.as_ptr(), &mut image) } == 0 {
                break;
            }
            last = Some(image);
        }
        let Some(image) = last else { return Ok(None) };
        // SAFETY: a constant.
        if image.format != unsafe { uloggd_vp9_i420() } || image.bit_depth != 8 {
            return Err(DecodeError::Format);
        }
        if image.strides.iter().any(|&stride| stride <= 0)
            || image.planes.iter().any(|plane| plane.is_null())
        {
            return Err(DecodeError::Format);
        }
        let (width, height) = (image.width as usize, image.height as usize);
        let (chroma_width, chroma_height) = (width.div_ceil(2), height.div_ceil(2));
        let y_stride = image.strides[0] as usize;
        let uv_stride = image.strides[1] as usize;
        if image.strides[2] as usize != uv_stride || y_stride < width || uv_stride < chroma_width {
            return Err(DecodeError::Format);
        }
        let plane = |index: usize, stride: usize, rows: usize, row: usize| {
            let length = stride * (rows - 1) + row;
            // SAFETY: libvpx allocated `rows` rows of `stride` bytes for this
            // plane (the last one at least `row` bytes long), and they stay
            // valid while the decoder is borrowed.
            unsafe { std::slice::from_raw_parts(image.planes[index], length) }
        };
        Ok(Some(Image {
            width: image.width,
            height: image.height,
            color_space: match image.color_space {
                1 => ColorSpace::Bt601,
                2 => ColorSpace::Bt709,
                3 => ColorSpace::Smpte170,
                4 => ColorSpace::Smpte240,
                5 => ColorSpace::Bt2020,
                7 => ColorSpace::Srgb,
                _ => ColorSpace::Unknown,
            },
            full_range: image.full_range != 0,
            y: plane(0, y_stride, height, width),
            u: plane(1, uv_stride, chroma_height, chroma_width),
            v: plane(2, uv_stride, chroma_height, chroma_width),
            y_stride,
            uv_stride,
            _decoder: PhantomData,
        }))
    }
}

impl Drop for Decoder {
    fn drop(&mut self) {
        // SAFETY: opened by `new`, closed once.
        unsafe { uloggd_vp9_close(self.raw.as_ptr()) }
    }
}

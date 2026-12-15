/**
 * Normalizes uploaded or photographed grocery list images client-side before OCR:
 * - Handles large phone photos (10MB+), PNG, WebP, BMP, and EXIF-rotated photos.
 * - Auto-orients via browser image decoding + resizes to max 1600px on the longest edge.
 * - Outputs a clean, crisp JPEG data URL well under API payload limits.
 */
export async function preprocessImageForOcr(
  file: File,
  maxDimension = 1600,
  jpegQuality = 0.88
): Promise<{ dataUrl: string; mimeType: string }> {
  // Fast fallback reader if canvas cannot decode an exotic format (e.g. HEIC on desktop browsers)
  const readRawDataUrl = (): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          resolve(reader.result);
        } else {
          reject(new Error('Could not read the selected image file.'));
        }
      };
      reader.onerror = () => reject(new Error('Failed to read image file.'));
      reader.readAsDataURL(file);
    });

  try {
    // createImageBitmap applies EXIF orientation automatically in modern browsers
    if (typeof createImageBitmap === 'function') {
      const bitmap = await createImageBitmap(file, {
        imageOrientation: 'from-image',
      });
      try {
        const scale = Math.min(
          1,
          maxDimension / Math.max(bitmap.width, bitmap.height)
        );
        const targetW = Math.max(1, Math.round(bitmap.width * scale));
        const targetH = Math.max(1, Math.round(bitmap.height * scale));

        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Canvas context unavailable');

        // Fill white background so transparent PNGs remain clearly readable for OCR
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, targetW, targetH);
        ctx.drawImage(bitmap, 0, 0, targetW, targetH);

        const dataUrl = canvas.toDataURL('image/jpeg', jpegQuality);
        return { dataUrl, mimeType: 'image/jpeg' };
      } finally {
        bitmap.close();
      }
    }

    // Fallback via Image element
    const rawUrl = await readRawDataUrl();
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image decode failed'));
      el.src = rawUrl;
    });

    const scale = Math.min(
      1,
      maxDimension / Math.max(img.naturalWidth, img.naturalHeight)
    );
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return { dataUrl: rawUrl, mimeType: file.type || 'image/jpeg' };

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return {
      dataUrl: canvas.toDataURL('image/jpeg', jpegQuality),
      mimeType: 'image/jpeg',
    };
  } catch {
    // If browser cannot decode HEIC/HEIF onto canvas, pass raw base64 directly to Gemini Vision (which natively supports HEIC)
    const rawUrl = await readRawDataUrl();
    const mime =
      file.type && file.type.startsWith('image/') ? file.type : 'image/jpeg';
    return { dataUrl: rawUrl, mimeType: mime };
  }
}

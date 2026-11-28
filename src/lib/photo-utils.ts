const MAX_PHOTO_FILE_BYTES = 8 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp"]);
const TARGET_WIDTH = 360;
const TARGET_HEIGHT = 480; // Rasio standar pas foto 3:4

const loadImageElement = (objectUrl: string): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Berkas gambar gagal dibaca. Coba pilih gambar JPG atau PNG lain."));
    img.src = objectUrl;
  });

/**
 * Memvalidasi berkas foto profil, memotong ke rasio pas foto 3:4 (fokus atas-tengah
 * agar kepala tidak terpotong), dan mengompresinya menjadi JPEG lokal yang ringan.
 */
export const processProfilePhotoFile = async (file: File): Promise<string> => {
  if (typeof window === "undefined") {
    throw new Error("Pemrosesan foto hanya tersedia di browser.");
  }

  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  const isAllowedMime = ALLOWED_IMAGE_TYPES.has(file.type.toLowerCase());
  const isAllowedExt = ["jpg", "jpeg", "png", "webp"].includes(ext);

  if (!isAllowedMime && !isAllowedExt) {
    throw new Error("Format foto belum didukung. Gunakan berkas JPG, PNG, atau WebP.");
  }

  if (file.size > MAX_PHOTO_FILE_BYTES) {
    throw new Error("Ukuran foto melebihi batas 8 MB. Pilih foto yang lebih ringan.");
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImageElement(objectUrl);
    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    if (!srcW || !srcH) {
      throw new Error("Dimensi foto tidak valid.");
    }

    const targetRatio = TARGET_WIDTH / TARGET_HEIGHT;
    const srcRatio = srcW / srcH;

    let cropW = srcW;
    let cropH = srcH;
    let sx = 0;
    let sy = 0;

    if (srcRatio > targetRatio) {
      cropW = srcH * targetRatio;
      sx = (srcW - cropW) / 2;
    } else if (srcRatio < targetRatio) {
      cropH = srcW / targetRatio;
      sy = Math.max(0, (srcH - cropH) * 0.25);
    }

    const canvas = document.createElement("canvas");
    canvas.width = TARGET_WIDTH;
    canvas.height = TARGET_HEIGHT;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Browser tidak mendukung pemrosesan kanvas untuk foto.");
    }

    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, TARGET_WIDTH, TARGET_HEIGHT);
    ctx.drawImage(img, sx, sy, cropW, cropH, 0, 0, TARGET_WIDTH, TARGET_HEIGHT);

    return canvas.toDataURL("image/jpeg", 0.88);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
};

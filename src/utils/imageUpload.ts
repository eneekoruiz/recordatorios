export interface CompressedImage {
  dataUrl: string;
  contentType: string;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('No se pudo leer el archivo de imagen.'));
    reader.readAsDataURL(file);
  });
}

export async function compressImageToDataUrl(
  file: File,
  maxDimension = 1200,
  quality = 0.8
): Promise<CompressedImage> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Selecciona un archivo de imagen válido.');
  }

  if (file.type === 'image/gif' && file.size <= 4 * 1024 * 1024) {
    const dataUrl = await readFileAsDataUrl(file);
    return { dataUrl, contentType: 'image/gif' };
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('No se pudo decodificar la imagen.'));
      el.src = objectUrl;
    });

    const scale = Math.min(1, maxDimension / Math.max(img.width || 1, img.height || 1));
    const width = Math.max(1, Math.round((img.width || 1) * scale));
    const height = Math.max(1, Math.round((img.height || 1) * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      const dataUrl = await readFileAsDataUrl(file);
      return { dataUrl, contentType: file.type || 'image/jpeg' };
    }

    ctx.drawImage(img, 0, 0, width, height);

    let dataUrl = canvas.toDataURL('image/webp', quality);
    let contentType = 'image/webp';
    if (!dataUrl.startsWith('data:image/webp')) {
      dataUrl = canvas.toDataURL('image/jpeg', quality);
      contentType = 'image/jpeg';
    }

    return { dataUrl, contentType };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function uploadTaskImage(
  file: File,
  token: string | null,
  apiBase: string
): Promise<string> {
  const { dataUrl, contentType } = await compressImageToDataUrl(file);
  if (!token) {
    return dataUrl;
  }

  try {
    const response = await fetch(`${apiBase}/api/upload`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`,
      },
      body: JSON.stringify({
        dataUrl,
        filename: file.name,
        contentType,
      }),
    });

    if (!response.ok) {
      return dataUrl;
    }

    const data = await response.json();
    return typeof data?.url === 'string' && data.url ? data.url : dataUrl;
  } catch {
    // Offline-first fallback: persist compressed inline image locally
    return dataUrl;
  }
}

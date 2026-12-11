// Lets the browser pick a catalog photo sized for the slot it fills.
// Unsplash resizes on request, so each card offers a srcset of widths and the
// browser downloads only the one that matches its layout and pixel density;
// auto=format serves AVIF or WebP where the browser accepts them.

const UNSPLASH_HOST = "images.unsplash.com";
export const IMAGE_WIDTHS = [96, 160, 240, 320, 480, 640, 960] as const;
export const DEFAULT_WIDTH = 480;
export const IMAGE_QUALITY = 70;

export type ResponsiveImage = { src: string; srcSet?: string; sizes?: string };

function resizable(url: string): URL | null {
  try {
    const parsed = new URL(url);
    return parsed.host === UNSPLASH_HOST && parsed.pathname.startsWith("/photo-") ? parsed : null;
  } catch {
    return null;
  }
}

export function sizedImageUrl(url: string, width: number): string {
  const parsed = resizable(url);
  if (!parsed) return url;
  parsed.searchParams.set("w", String(width));
  parsed.searchParams.set("q", String(IMAGE_QUALITY));
  parsed.searchParams.set("auto", "format");
  if (!parsed.searchParams.has("fit")) parsed.searchParams.set("fit", "crop");
  return parsed.toString();
}

/** Spread onto an <img>: `<img {...responsiveImage(url, "45vw")} />`. */
export function responsiveImage(url: string, sizes: string): ResponsiveImage {
  if (!resizable(url)) return { src: url };
  return {
    src: sizedImageUrl(url, DEFAULT_WIDTH),
    srcSet: IMAGE_WIDTHS.map((width) => `${sizedImageUrl(url, width)} ${width}w`).join(", "),
    sizes,
  };
}

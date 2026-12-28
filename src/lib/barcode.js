/**
 * Barcode scanning for the pantry, in the browser with the phone's camera.
 *
 * Chrome on Android has the BarcodeDetector API built in. Safari on iPhone
 * doesn't, so there the same API is loaded from the barcode-detector
 * package (ZXing in WebAssembly) off jsDelivr, the first time it's needed.
 * Nothing is installed with the app, and it isn't downloaded until a scan.
 *
 * Product names come from Open Food Facts, a free food database that needs
 * no key. Store brands are often missing; then she types the name.
 */

const PONYFILL_URL = 'https://fastly.jsdelivr.net/npm/barcode-detector@3.2.6/dist/es/ponyfill.min.js'
const FORMATS = ['upc_a', 'upc_e', 'ean_13', 'ean_8']

export const cameraAvailable = () => typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia)

/** A detector for grocery barcodes: the browser's own when it reads them, the library's otherwise. */
export async function makeDetector() {
  const Native = typeof window !== 'undefined' ? window.BarcodeDetector : undefined
  if (Native) {
    try {
      const supported = await Native.getSupportedFormats()
      const formats = FORMATS.filter((f) => supported.includes(f))
      if (formats.length) return new Native({ formats })
    } catch {
      /* fall through to the library */
    }
  }
  const { BarcodeDetector } = await import(/* @vite-ignore */ PONYFILL_URL)
  return new BarcodeDetector({ formats: FORMATS })
}

/** Digits only, 8 to 14 of them: what a typed or scanned grocery barcode looks like. */
export function cleanBarcode(text) {
  const digits = (text || '').replace(/\D/g, '')
  return digits.length >= 8 && digits.length <= 14 ? digits : null
}

/** Pick a readable name out of an Open Food Facts product. */
export function productNameFrom(product) {
  if (!product) return null
  const name = (product.product_name_en || product.product_name || product.generic_name_en || product.generic_name || '').trim()
  if (!name) return null
  const brand = (product.brands || '').split(',')[0].trim()
  return brand && !name.toLowerCase().includes(brand.toLowerCase()) ? `${brand} ${name}` : name
}

/** Look a barcode up in Open Food Facts. Returns the product name, or null if it isn't there. */
export async function lookupBarcode(code, fetchImpl = fetch) {
  const url = `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}.json?fields=product_name,product_name_en,generic_name,generic_name_en,brands`
  const res = await fetchImpl(url)
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`lookup failed (${res.status})`)
  const data = await res.json()
  return data?.status === 1 ? productNameFrom(data.product) : null
}

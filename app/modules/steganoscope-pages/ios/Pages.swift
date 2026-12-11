// Pages of a PDF drawn as pictures, for a receiver that has the whole file and for a sender that makes small pictures of the first
// pages. It has no dependency on the app, so it is tested on its own (see docs/development.md).
import CoreGraphics
import Foundation
import ImageIO
import PDFKit
import UniformTypeIdentifiers

struct PagesError: LocalizedError {
  let message: String
  var errorDescription: String? { message }
}

// Bounds, checked before anything is drawn (the first two are the same as in src/lib/documents.ts).
let maxPdfBytes = 64 * 1024 * 1024
let maxPdfPages = 99_999
let maxPageSide = 2048

// A PDF that is plain and whole, within bounds: not larger than a renderer is given, a PDF at its start, not locked, and with pages.
private func open(_ source: URL) throws -> PDFDocument {
  let size = (try? FileManager.default.attributesOfItem(atPath: source.path)[.size] as? Int) ?? nil
  guard let size else { throw PagesError(message: "The document cannot be read.") }
  if size > maxPdfBytes { throw PagesError(message: "The document is too large to draw.") }
  guard let handle = try? FileHandle(forReadingFrom: source) else { throw PagesError(message: "The document cannot be read.") }
  defer { try? handle.close() }
  guard let head = try? handle.read(upToCount: 5), head == Data("%PDF-".utf8) else { throw PagesError(message: "This is not a PDF.") }
  guard let document = PDFDocument(url: source) else { throw PagesError(message: "The PDF cannot be opened.") }
  if document.isLocked || document.isEncrypted && !document.allowsPrinting { throw PagesError(message: "The PDF is locked.") }
  if document.pageCount < 1 { throw PagesError(message: "The PDF has no pages.") }
  if document.pageCount > maxPdfPages { throw PagesError(message: "The PDF has too many pages.") }
  return document
}

func pdfPageCount(_ source: URL) throws -> Int {
  try open(source).pageCount
}

// Draws page `index` (from 0) on white, with its longer side `side` pixels, and writes it to `target` as a PNG, replacing a file that is
// there. Nothing is written if anything is refused.
func renderPdfPage(_ source: URL, index: Int, side: Int, target: URL) throws {
  if side < 1 || side > maxPageSide { throw PagesError(message: "The size asked for is out of bounds.") }
  let document = try open(source)
  if index < 0 || index >= document.pageCount { throw PagesError(message: "There is no such page.") }
  guard let page = document.page(at: index) else { throw PagesError(message: "There is no such page.") }
  let box = page.bounds(for: .cropBox)
  if box.width < 1 || box.height < 1 || !box.width.isFinite || !box.height.isFinite { throw PagesError(message: "The page has no size.") }
  let scale = CGFloat(side) / max(box.width, box.height)
  let w = max(1, Int((box.width * scale).rounded())), h = max(1, Int((box.height * scale).rounded()))
  guard let context = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else {
    throw PagesError(message: "The page cannot be drawn.")
  }
  context.setFillColor(gray: 1, alpha: 1)
  context.fill(CGRect(x: 0, y: 0, width: w, height: h))
  context.interpolationQuality = .high
  context.scaleBy(x: scale, y: scale)
  context.translateBy(x: -box.origin.x, y: -box.origin.y)
  page.draw(with: .cropBox, to: context)
  guard let image = context.makeImage() else { throw PagesError(message: "The page cannot be drawn.") }
  let data = NSMutableData()
  guard let encoder = CGImageDestinationCreateWithData(data, UTType.png.identifier as CFString, 1, nil) else { throw PagesError(message: "The page cannot be saved.") }
  CGImageDestinationAddImage(encoder, image, nil)
  if !CGImageDestinationFinalize(encoder) { throw PagesError(message: "The page cannot be saved.") }
  do { try (data as Data).write(to: target, options: .atomic) } catch { throw PagesError(message: "The page cannot be saved.") }
}

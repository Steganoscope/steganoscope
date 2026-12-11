// Checks, on a Mac, that a page of a PDF is drawn at the size asked for, and that what is not a whole, plain PDF within bounds is
// refused with an error and leaves no picture behind (test/pages.test.mjs compiles and runs it).
import CoreGraphics
import Foundation
import ImageIO

var failed = false
func check(_ ok: Bool, _ what: String) { if !ok { failed = true; print("FAIL \(what)") } }
func refuses(_ what: String, _ work: () throws -> Void) {
  do { try work(); check(false, "\(what) should be refused") } catch {}
}

let dir = URL(fileURLWithPath: NSTemporaryDirectory()).appendingPathComponent("steganoscope-pages-\(getpid())")
try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
defer { try? FileManager.default.removeItem(at: dir) }

// A PDF of the given page sizes, each with a black bar across it, optionally locked with a password.
func makePdf(_ sizes: [CGSize], password: String? = nil) -> Data {
  let data = NSMutableData()
  let consumer = CGDataConsumer(data: data)!
  var info: [CFString: Any] = [:]
  if let password { info[kCGPDFContextUserPassword] = password; info[kCGPDFContextOwnerPassword] = password }
  var first = CGRect(origin: .zero, size: sizes[0])
  let context = CGContext(consumer: consumer, mediaBox: &first, info as CFDictionary)!
  for size in sizes {
    var box = CGRect(origin: .zero, size: size)
    context.beginPDFPage([kCGPDFContextMediaBox: Data(bytes: &box, count: MemoryLayout<CGRect>.size)] as CFDictionary)
    context.setFillColor(gray: 0, alpha: 1)
    context.fill(CGRect(x: size.width * 0.1, y: size.height * 0.45, width: size.width * 0.8, height: size.height * 0.1))
    context.endPDFPage()
  }
  context.closePDF()
  return data as Data
}

// The size of a PNG and whether it has dark and light pixels in it.
func look(_ url: URL) -> (w: Int, h: Int, dark: Bool, light: Bool)? {
  guard let source = CGImageSourceCreateWithURL(url as CFURL, nil), let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else { return nil }
  let w = image.width, h = image.height
  var pixels = [UInt8](repeating: 0, count: w * h)
  let ctx = CGContext(data: &pixels, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w, space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue)!
  ctx.draw(image, in: CGRect(x: 0, y: 0, width: w, height: h))
  return (w, h, pixels.contains { $0 < 60 }, pixels.contains { $0 > 200 })
}

let good = dir.appendingPathComponent("good.pdf")
try makePdf([CGSize(width: 595, height: 842), CGSize(width: 842, height: 595), CGSize(width: 300, height: 300)]).write(to: good)

check((try? pdfPageCount(good)) == 3, "three pages are counted")
let out = dir.appendingPathComponent("p0.png")
try renderPdfPage(good, index: 0, side: 200, target: out)
if let p = look(out) { check(p.h == 200 && p.w == 141, "a portrait page is 200 high: \(p.w)x\(p.h)"); check(p.dark && p.light, "the page is drawn on white") } else { check(false, "page 0 is a picture") }
let wide = dir.appendingPathComponent("p1.png")
try renderPdfPage(good, index: 1, side: 320, target: wide)
if let p = look(wide) { check(p.w == 320 && p.h == 226, "a landscape page is 320 wide: \(p.w)x\(p.h)") } else { check(false, "page 1 is a picture") }
try renderPdfPage(good, index: 0, side: 200, target: out) // again over what is there
check(look(out) != nil, "an existing picture is replaced")

// What is refused
let none = dir.appendingPathComponent("none.png")
func refusedWithNoFile(_ what: String, _ work: () throws -> Void) { refuses(what, work); check(!FileManager.default.fileExists(atPath: none.path), "\(what) leaves no picture") }
refusedWithNoFile("a page past the end") { try renderPdfPage(good, index: 3, side: 200, target: none) }
refusedWithNoFile("a negative page") { try renderPdfPage(good, index: -1, side: 200, target: none) }
refusedWithNoFile("a side of 0") { try renderPdfPage(good, index: 0, side: 0, target: none) }
refusedWithNoFile("a side above the largest") { try renderPdfPage(good, index: 0, side: maxPageSide + 1, target: none) }
refusedWithNoFile("a file that is not there") { try renderPdfPage(dir.appendingPathComponent("absent.pdf"), index: 0, side: 200, target: none) }

let text = dir.appendingPathComponent("text.pdf")
try Data("hello, this is not a pdf at all, but it is long enough".utf8).write(to: text)
refusedWithNoFile("something that is not a PDF") { try renderPdfPage(text, index: 0, side: 200, target: none) }
refuses("a count of something that is not a PDF") { _ = try pdfPageCount(text) }

let bytes = try Data(contentsOf: good)
let cut = dir.appendingPathComponent("cut.pdf")
try bytes.prefix(bytes.count * 61 / 100).write(to: cut)
refusedWithNoFile("a PDF cut short") { try renderPdfPage(cut, index: 0, side: 200, target: none) }

let locked = dir.appendingPathComponent("locked.pdf")
try makePdf([CGSize(width: 300, height: 300)], password: "secret").write(to: locked)
refusedWithNoFile("a PDF that needs a password") { try renderPdfPage(locked, index: 0, side: 200, target: none) }

let huge = dir.appendingPathComponent("huge.pdf") // a sparse file larger than the renderer is given
FileManager.default.createFile(atPath: huge.path, contents: Data("%PDF-1.7\n".utf8))
let handle = try FileHandle(forWritingTo: huge)
try handle.truncate(atOffset: UInt64(maxPdfBytes) + 1)
try handle.close()
refusedWithNoFile("a file larger than the renderer is given") { try renderPdfPage(huge, index: 0, side: 200, target: none) }

if failed { exit(1) }
print("ok")

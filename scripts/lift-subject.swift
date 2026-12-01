// lift-subject.swift
//
// Cuts the main subject (a person) out of a photo with Apple Vision subject lifting
// (VNGenerateForegroundInstanceMaskRequest, macOS 14 or later) and writes a PNG whose
// background is transparent. The alpha channel is Vision's soft matte, so hair and
// shoulders keep smooth edges. The output has the same pixel size as the upright input.
//
// Usage:
//   swift scripts/lift-subject.swift <input> <output.png> [--json <meta.json>] [--all-instances]
//
//   <input>           any image ImageIO can read (JPEG, PNG, TIFF, HEIC, WebP)
//   <output.png>      cutout with a transparent background (written atomically)
//   --json <file>     also write detection details as JSON: image size, subject box,
//                     coverage and detected face boxes (pixels, top-left origin).
//                     Written even when no subject is found, so callers can still
//                     frame a fallback vignette around the face.
//   --all-instances   keep every foreground instance. By default only the main subject
//                     is kept: the instance under the largest face, else the largest one.
//
// Exit codes: 0 subject lifted, 2 no subject found, 64 usage error,
//             65 unreadable input, 70 Vision failure, 73 cannot write output.
//
// process-portraits.mjs compiles this file once with swiftc and caches the binary;
// running it with `swift` directly works too, it is just slower to start.

import CoreGraphics
import CoreVideo
import Foundation
import ImageIO
import UniformTypeIdentifiers
import Vision

// MARK: - Command line

struct Options {
  var input: String
  var output: String
  var json: String?
  var allInstances: Bool
}

func printError(_ message: String) {
  FileHandle.standardError.write(Data(("lift-subject: " + message + "\n").utf8))
}

func fail(_ message: String, _ code: Int32) -> Never {
  printError(message)
  exit(code)
}

func usage(_ code: Int32 = 64) -> Never {
  let text = """
    Usage: swift scripts/lift-subject.swift <input> <output.png> [--json <meta.json>] [--all-instances]

    Cuts the person out of a photo with Apple Vision subject lifting (macOS 14 or later)
    and writes a PNG with a transparent background. Exits with status 2 when no subject is found.

    """
  if code == 0 {
    FileHandle.standardOutput.write(Data(text.utf8))
  } else {
    FileHandle.standardError.write(Data(text.utf8))
  }
  exit(code)
}

func parseOptions() -> Options {
  var positional: [String] = []
  var json: String?
  var allInstances = false
  var args = CommandLine.arguments.dropFirst().makeIterator()
  while let arg = args.next() {
    switch arg {
    case "--json":
      guard let value = args.next() else { usage() }
      json = value
    case "--all-instances":
      allInstances = true
    case "-h", "--help":
      usage(0)
    default:
      if arg.hasPrefix("--") { usage() }
      positional.append(arg)
    }
  }
  guard positional.count == 2 else { usage() }
  return Options(input: positional[0], output: positional[1], json: json, allInstances: allInstances)
}

// MARK: - Image loading

struct Bitmap {
  let image: CGImage
  let width: Int
  let height: Int
  /// Straight (non-premultiplied) RGBA, 8 bits per channel, fully opaque.
  let rgba: [UInt8]
}

/// Loads the first frame, applies the EXIF orientation and flattens it onto white in sRGB,
/// so grayscale, 16-bit, CMYK and transparent sources all reach Vision the same way.
func loadUpright(_ url: URL) -> Bitmap? {
  guard let source = CGImageSourceCreateWithURL(url as CFURL, nil), CGImageSourceGetCount(source) > 0 else {
    return nil
  }
  let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any] ?? [:]
  let pixelWidth = (properties[kCGImagePropertyPixelWidth] as? NSNumber)?.intValue ?? 0
  let pixelHeight = (properties[kCGImagePropertyPixelHeight] as? NSNumber)?.intValue ?? 0
  let thumbnailOptions: [CFString: Any] = [
    kCGImageSourceCreateThumbnailFromImageAlways: true,
    kCGImageSourceCreateThumbnailWithTransform: true,
    kCGImageSourceThumbnailMaxPixelSize: max(pixelWidth, pixelHeight, 1),
    kCGImageSourceShouldCacheImmediately: true,
  ]
  guard let oriented = CGImageSourceCreateThumbnailAtIndex(source, 0, thumbnailOptions as CFDictionary) else {
    return nil
  }
  let width = oriented.width
  let height = oriented.height
  guard width > 0, height > 0, let sRGB = CGColorSpace(name: CGColorSpace.sRGB) else { return nil }

  var rgba = [UInt8](repeating: 0, count: width * height * 4)
  let drawn: CGImage? = rgba.withUnsafeMutableBytes { buffer -> CGImage? in
    guard
      let context = CGContext(
        data: buffer.baseAddress, width: width, height: height, bitsPerComponent: 8,
        bytesPerRow: width * 4, space: sRGB,
        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
    else { return nil }
    context.setFillColor(CGColor(srgbRed: 1, green: 1, blue: 1, alpha: 1))
    context.fill(CGRect(x: 0, y: 0, width: width, height: height))
    context.interpolationQuality = .high
    context.draw(oriented, in: CGRect(x: 0, y: 0, width: width, height: height))
    return context.makeImage()
  }
  guard let image = drawn else { return nil }
  // The context was filled with opaque white first, so premultiplied equals straight RGBA.
  return Bitmap(image: image, width: width, height: height, rgba: rgba)
}

// MARK: - Faces

struct Face {
  let x: Double
  let y: Double
  let width: Double
  let height: Double
  let confidence: Double
  let rollDegrees: Double?
  let yawDegrees: Double?

  var area: Double { width * height }
  var json: [String: Any] {
    var out: [String: Any] = [
      "x": Int(x.rounded()), "y": Int(y.rounded()),
      "width": Int(width.rounded()), "height": Int(height.rounded()),
      "confidence": decimal(confidence, 3),
    ]
    if let roll = rollDegrees { out["roll"] = decimal(roll, 1) }
    if let yaw = yawDegrees { out["yaw"] = decimal(yaw, 1) }
    return out
  }
}

/// A JSON number with at most `digits` decimals (JSONSerialization prints Doubles in full).
func decimal(_ value: Double, _ digits: Int) -> NSDecimalNumber {
  NSDecimalNumber(string: String(format: "%.\(digits)f", value), locale: Locale(identifier: "en_US_POSIX"))
}

func detectFaces(_ handler: VNImageRequestHandler, width: Int, height: Int) -> [Face] {
  let request = VNDetectFaceRectanglesRequest()
  do {
    try handler.perform([request])
  } catch {
    printError("face detection failed (continuing without faces): \(error.localizedDescription)")
    return []
  }
  let faces = (request.results ?? []).map { observation -> Face in
    let box = observation.boundingBox  // normalized, origin at bottom left
    return Face(
      x: Double(box.minX) * Double(width),
      y: (1 - Double(box.maxY)) * Double(height),
      width: Double(box.width) * Double(width),
      height: Double(box.height) * Double(height),
      confidence: Double(observation.confidence),
      rollDegrees: observation.roll.map { $0.doubleValue * 180 / .pi },
      yawDegrees: observation.yaw.map { $0.doubleValue * 180 / .pi })
  }
  return faces.sorted { $0.area > $1.area }
}

// MARK: - Instances

/// Pixel count of every instance label in Vision's low-resolution instance map,
/// plus the count of each label inside `focus` (normalized, top-left origin).
func instanceStatistics(_ buffer: CVPixelBuffer, focus: CGRect?) -> (areas: [Int: Int], inFocus: [Int: Int]) {
  CVPixelBufferLockBaseAddress(buffer, .readOnly)
  defer { CVPixelBufferUnlockBaseAddress(buffer, .readOnly) }
  guard
    CVPixelBufferGetPixelFormatType(buffer) == kCVPixelFormatType_OneComponent8,
    let base = CVPixelBufferGetBaseAddress(buffer)
  else { return ([:], [:]) }
  let width = CVPixelBufferGetWidth(buffer)
  let height = CVPixelBufferGetHeight(buffer)
  let bytesPerRow = CVPixelBufferGetBytesPerRow(buffer)
  var areas: [Int: Int] = [:]
  var inFocus: [Int: Int] = [:]
  let fx0 = focus.map { Int($0.minX * CGFloat(width)) } ?? -1
  let fx1 = focus.map { Int($0.maxX * CGFloat(width)) } ?? -1
  let fy0 = focus.map { Int($0.minY * CGFloat(height)) } ?? -1
  let fy1 = focus.map { Int($0.maxY * CGFloat(height)) } ?? -1
  for y in 0..<height {
    let row = base.advanced(by: y * bytesPerRow).assumingMemoryBound(to: UInt8.self)
    for x in 0..<width {
      let label = Int(row[x])
      guard label > 0 else { continue }
      areas[label, default: 0] += 1
      if x >= fx0, x <= fx1, y >= fy0, y <= fy1 { inFocus[label, default: 0] += 1 }
    }
  }
  return (areas, inFocus)
}

func chooseInstances(
  _ observation: VNInstanceMaskObservation, faces: [Face], width: Int, height: Int, keepAll: Bool
) -> IndexSet {
  let all = observation.allInstances
  if keepAll || all.count <= 1 { return all }
  var focus: CGRect?
  if let face = faces.first {
    focus = CGRect(
      x: face.x / Double(width), y: face.y / Double(height),
      width: face.width / Double(width), height: face.height / Double(height))
  }
  let stats = instanceStatistics(observation.instanceMask, focus: focus)
  if let best = stats.inFocus.filter({ all.contains($0.key) }).max(by: { $0.value < $1.value }), best.value > 0 {
    return IndexSet(integer: best.key)
  }
  if let largest = stats.areas.filter({ all.contains($0.key) }).max(by: { $0.value < $1.value }) {
    return IndexSet(integer: largest.key)
  }
  return all
}

// MARK: - Output

func writeJSON(_ object: [String: Any], to path: String) {
  do {
    let data = try JSONSerialization.data(withJSONObject: object, options: [.prettyPrinted, .sortedKeys])
    try (data + Data("\n".utf8)).write(to: URL(fileURLWithPath: path), options: .atomic)
  } catch {
    fail("cannot write \(path): \(error.localizedDescription)", 73)
  }
}

func writePNG(rgba: [UInt8], width: Int, height: Int, to url: URL) throws {
  guard let sRGB = CGColorSpace(name: CGColorSpace.sRGB),
    let provider = CGDataProvider(data: Data(rgba) as CFData),
    let image = CGImage(
      width: width, height: height, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: width * 4,
      space: sRGB, bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.last.rawValue),
      provider: provider, decode: nil, shouldInterpolate: false, intent: .defaultIntent)
  else {
    throw NSError(domain: "lift-subject", code: 1, userInfo: [NSLocalizedDescriptionKey: "cannot build output image"])
  }
  let directory = url.deletingLastPathComponent()
  try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
  let temporary = directory.appendingPathComponent(".\(url.lastPathComponent).\(getpid()).tmp")
  guard let destination = CGImageDestinationCreateWithURL(temporary as CFURL, UTType.png.identifier as CFString, 1, nil)
  else {
    throw NSError(domain: "lift-subject", code: 2, userInfo: [NSLocalizedDescriptionKey: "cannot create \(temporary.path)"])
  }
  CGImageDestinationAddImage(destination, image, nil)
  guard CGImageDestinationFinalize(destination) else {
    try? FileManager.default.removeItem(at: temporary)
    throw NSError(domain: "lift-subject", code: 3, userInfo: [NSLocalizedDescriptionKey: "cannot encode PNG"])
  }
  if FileManager.default.fileExists(atPath: url.path) {
    _ = try FileManager.default.replaceItemAt(url, withItemAt: temporary)
  } else {
    try FileManager.default.moveItem(at: temporary, to: url)
  }
}

// MARK: - Main

let options = parseOptions()
let inputURL = URL(fileURLWithPath: options.input)
let outputURL = URL(fileURLWithPath: options.output)

guard let bitmap = loadUpright(inputURL) else { fail("cannot read image \(options.input)", 65) }
let width = bitmap.width
let height = bitmap.height

let handler = VNImageRequestHandler(cgImage: bitmap.image, orientation: .up, options: [:])
let faces = detectFaces(handler, width: width, height: height)

var meta: [String: Any] = [
  "input": inputURL.lastPathComponent,
  "width": width,
  "height": height,
  "faces": faces.map { $0.json },
  "subjectFound": false,
]

let maskRequest = VNGenerateForegroundInstanceMaskRequest()
do {
  try handler.perform([maskRequest])
} catch {
  if let json = options.json { writeJSON(meta, to: json) }
  fail("subject lifting failed: \(error.localizedDescription)", 70)
}

guard let observation = maskRequest.results?.first, !observation.allInstances.isEmpty else {
  if let json = options.json { writeJSON(meta, to: json) }
  fail("no subject found in \(options.input)", 2)
}

let selected = chooseInstances(observation, faces: faces, width: width, height: height, keepAll: options.allInstances)

let matte: CVPixelBuffer
do {
  matte = try observation.generateScaledMaskForImage(forInstances: selected, from: handler)
} catch {
  if let json = options.json { writeJSON(meta, to: json) }
  fail("cannot build the subject mask: \(error.localizedDescription)", 70)
}

CVPixelBufferLockBaseAddress(matte, .readOnly)
let matteWidth = CVPixelBufferGetWidth(matte)
let matteHeight = CVPixelBufferGetHeight(matte)
let matteFormat = CVPixelBufferGetPixelFormatType(matte)
let matteRowBytes = CVPixelBufferGetBytesPerRow(matte)
guard let matteBase = CVPixelBufferGetBaseAddress(matte) else {
  fail("subject mask has no pixel data", 70)
}
guard matteWidth == width, matteHeight == height else {
  fail("subject mask is \(matteWidth)x\(matteHeight), expected \(width)x\(height)", 70)
}

var output = bitmap.rgba
var covered = 0
var minX = width, minY = height, maxX = -1, maxY = -1
for y in 0..<height {
  let row = matteBase.advanced(by: y * matteRowBytes)
  for x in 0..<width {
    let value: Float
    switch matteFormat {
    case kCVPixelFormatType_OneComponent32Float:
      value = row.assumingMemoryBound(to: Float.self)[x]
    case kCVPixelFormatType_OneComponent8:
      value = Float(row.assumingMemoryBound(to: UInt8.self)[x]) / 255
    default:
      fail("unsupported mask pixel format \(matteFormat)", 70)
    }
    let alpha = UInt8(max(0, min(255, (value * 255).rounded())))
    output[(y * width + x) * 4 + 3] = alpha
    if alpha >= 128 {
      covered += 1
      if x < minX { minX = x }
      if x > maxX { maxX = x }
      if y < minY { minY = y }
      if y > maxY { maxY = y }
    }
  }
}
CVPixelBufferUnlockBaseAddress(matte, .readOnly)

guard covered > 0 else {
  if let json = options.json { writeJSON(meta, to: json) }
  fail("no subject found in \(options.input) (empty mask)", 2)
}

do {
  try writePNG(rgba: output, width: width, height: height, to: outputURL)
} catch {
  fail("cannot write \(options.output): \(error.localizedDescription)", 73)
}

meta["subjectFound"] = true
meta["instanceCount"] = observation.allInstances.count
meta["selectedInstances"] = Array(selected)
meta["coverage"] = decimal(Double(covered) / Double(width * height), 4)
meta["subjectBox"] = ["x": minX, "y": minY, "width": maxX - minX + 1, "height": maxY - minY + 1]
if let json = options.json { writeJSON(meta, to: json) }
exit(0)

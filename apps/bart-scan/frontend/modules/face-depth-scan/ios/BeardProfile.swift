import Foundation
import UIKit
import CoreImage
import Vision
import simd

/// Gespeichertes Gesichtsprofil: Punktwolke des Kopfes aus dem Tiefenscan (Kopfkoordinaten, Meter),
/// 3D Lage der Vision Gesichtspunkte und pro Punkt die gesammelte Bart Bewertung aus den Fotos.
/// Alles liegt lokal in Documents/bart-profile und verlässt das Gerät nicht.
final class BeardProfile {
  static let shared = BeardProfile()

  private(set) var points: [SIMD3<Float>] = []
  private(set) var colors: [SIMD3<UInt8>] = []
  private(set) var landmarks: [SIMD3<Float>?] = []
  private(set) var beardSum: [Float] = []
  private(set) var beardCount: [Float] = []
  private(set) var photos: [[String: Any]] = []
  private var loaded = false
  private let lock = NSLock()

  private func locked<T>(_ body: () throws -> T) rethrows -> T {
    lock.lock()
    defer { lock.unlock() }
    return try body()
  }

  static let dir: URL = {
    let docs = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
    let d = docs.appendingPathComponent("bart-profile", isDirectory: true)
    try? FileManager.default.createDirectory(at: d, withIntermediateDirectories: true)
    return d
  }()

  private func file(_ name: String) -> URL { Self.dir.appendingPathComponent(name) }

  // MARK: Laden und Speichern

  func loadIfNeeded() {
    lock.lock(); defer { lock.unlock() }
    guard !loaded else { return }
    loaded = true
    points = Self.readVec3(file("points.bin"))
    colors = Self.readColors(file("colors.bin"))
    beardSum = Self.readFloats(file("beard_sum.bin"))
    beardCount = Self.readFloats(file("beard_count.bin"))
    if beardSum.count != points.count { beardSum = Array(repeating: 0, count: points.count) }
    if beardCount.count != points.count { beardCount = Array(repeating: 0, count: points.count) }
    if colors.count != points.count { colors = Array(repeating: SIMD3<UInt8>(128, 128, 128), count: points.count) }
    if let data = try? Data(contentsOf: file("landmarks.json")),
       let arr = try? JSONSerialization.jsonObject(with: data) as? [Any] {
      landmarks = arr.map { item in
        guard let v = item as? [Double], v.count == 3 else { return nil }
        return SIMD3<Float>(Float(v[0]), Float(v[1]), Float(v[2]))
      }
    }
    if let data = try? Data(contentsOf: file("photos.json")),
       let arr = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]] {
      photos = arr
    }
  }

  /// Neuer Scan ersetzt die Punktwolke. Die Foto Bewertungen passen dann nicht mehr und werden verworfen.
  func saveScan(points newPoints: [SIMD3<Float>], colors newColors: [SIMD3<UInt8>], landmarks newLandmarks: [SIMD3<Float>?]) throws {
    loadIfNeeded()
    lock.lock(); defer { lock.unlock() }
    points = newPoints
    colors = newColors
    landmarks = newLandmarks
    beardSum = Array(repeating: 0, count: newPoints.count)
    beardCount = Array(repeating: 0, count: newPoints.count)
    for p in photos { if let f = p["preview"] as? String { try? FileManager.default.removeItem(atPath: f) } }
    photos = []
    try Self.writeVec3(points, to: file("points.bin"))
    try Self.writeColors(colors, to: file("colors.bin"))
    try Self.writeFloats(beardSum, to: file("beard_sum.bin"))
    try Self.writeFloats(beardCount, to: file("beard_count.bin"))
    let lm: [Any] = landmarks.map { l in
      guard let l = l else { return NSNull() }
      return [Double(l.x), Double(l.y), Double(l.z)]
    }
    try JSONSerialization.data(withJSONObject: lm).write(to: file("landmarks.json"))
    try savePhotosList()
  }

  func resetBeard() throws {
    loadIfNeeded()
    lock.lock(); defer { lock.unlock() }
    beardSum = Array(repeating: 0, count: points.count)
    beardCount = Array(repeating: 0, count: points.count)
    for p in photos { if let f = p["preview"] as? String { try? FileManager.default.removeItem(atPath: f) } }
    photos = []
    try Self.writeFloats(beardSum, to: file("beard_sum.bin"))
    try Self.writeFloats(beardCount, to: file("beard_count.bin"))
    try savePhotosList()
  }

  private func savePhotosList() throws {
    try JSONSerialization.data(withJSONObject: photos).write(to: file("photos.json"))
  }

  func info() -> [String: Any] {
    loadIfNeeded()
    let validLandmarks = landmarks.compactMap { $0 }.count
    return ["hasScan": !points.isEmpty && validLandmarks >= 20, "points": points.count,
            "landmarks": validLandmarks, "photos": photos]
  }

  // MARK: Ziel Bart pro Punkt

  /// Bereich, in dem überhaupt Bart oder rasierte Haut erwartet wird (unteres Gesicht und Hals, vorne und seitlich).
  static func inBeardZone(_ p: SIMD3<Float>) -> Bool {
    p.y < 0.015 && p.z > -0.06
  }

  /// Für die AR Anzeige: 0 = nicht bewertet, 1 = Bart bleibt, 2 = rasieren, 3 = Grenzlinie.
  func targetClasses() -> [UInt8] {
    loadIfNeeded()
    lock.lock()
    let pts = points, sum = beardSum, cnt = beardCount
    lock.unlock()
    var cls = [UInt8](repeating: 0, count: pts.count)
    for i in 0..<pts.count where cnt[i] > 0 && Self.inBeardZone(pts[i]) {
      cls[i] = sum[i] / cnt[i] >= 0.5 ? 1 : 2
    }
    // Grenzlinie: Punkte, die einen Nachbarn der anderen Klasse im Umkreis von 3 mm haben
    let cell: Float = 0.003
    func key(_ p: SIMD3<Float>) -> SIMD3<Int32> {
      SIMD3<Int32>(Int32((p.x / cell).rounded(.down)), Int32((p.y / cell).rounded(.down)), Int32((p.z / cell).rounded(.down)))
    }
    var grid: [SIMD3<Int32>: UInt8] = [:] // Bit 1 = Bart, Bit 2 = rasieren
    for i in 0..<pts.count where cls[i] == 1 || cls[i] == 2 {
      grid[key(pts[i]), default: 0] |= cls[i]
    }
    var out = cls
    for i in 0..<pts.count where cls[i] == 1 {
      let k = key(pts[i])
      var border = false
      for dx in -1...1 where !border {
        for dy in -1...1 where !border {
          for dz in -1...1 {
            if let g = grid[k &+ SIMD3<Int32>(Int32(dx), Int32(dy), Int32(dz))], g & 2 != 0 { border = true; break }
          }
        }
      }
      if border { out[i] = 3 }
    }
    return out
  }

  // MARK: Foto auswerten

  enum PhotoError: LocalizedError {
    case noScan, unreadable, noFace, badFit
    var errorDescription: String? {
      switch self {
      case .noScan: return "E_NO_SCAN"
      case .unreadable: return "E_UNREADABLE"
      case .noFace: return "E_NO_FACE"
      case .badFit: return "E_BAD_FIT"
      }
    }
  }

  /// Wertet ein Foto des gewünschten Barts aus: Gesichtspunkte finden, Kopfpose schätzen, Punktwolke
  /// ins Foto projizieren, pro sichtbarem Punkt Bart oder Haut bestimmen und zum Profil addieren.
  func analyzePhoto(path: String) throws -> [String: Any] {
    loadIfNeeded()
    lock.lock()
    let pts = points, lms = landmarks
    lock.unlock()
    guard !pts.isEmpty, lms.compactMap({ $0 }).count >= 20 else { throw PhotoError.noScan }
    guard let upright = Self.loadUpright(path: path, maxSide: 1600) else { throw PhotoError.unreadable }

    // Beide Varianten probieren: Foto wie es ist und gespiegelt (Selfies werden oft gespiegelt gespeichert)
    var best: (img: RGBAImage, pose: AffinePose, flipped: Bool)?
    for flipped in [false, true] {
      guard let img = RGBAImage(cgImage: upright, flipHorizontal: flipped),
            let cg = img.makeCGImage(),
            let det = FaceLandmarkDetector.detect(cg) else { continue }
      var X: [SIMD3<Float>] = [], P: [SIMD2<Float>] = []
      for (i, p) in det.points.enumerated() where i < lms.count {
        if let l = lms[i] { X.append(l); P.append(SIMD2<Float>(Float(p.x), Float(p.y))) }
      }
      guard let pose = AffinePose.fit(X, P) else { continue }
      // Kamera muss vor dem Gesicht stehen (Blickrichtung zeigt in -z des Kopfes)
      guard pose.viewDir.z < -0.3 else { continue }
      if best == nil || pose.residual < best!.pose.residual { best = (img, pose, flipped) }
    }
    guard let fit = best else { throw PhotoError.noFace }
    guard fit.pose.residual < 0.12 else { throw PhotoError.badFit }

    // Sichtbarkeit über einen groben Tiefenpuffer
    let img = fit.img, pose = fit.pose
    let cellPx: Float = max(2, Float(max(img.width, img.height)) / 400)
    let gw = Int(Float(img.width) / cellPx) + 1, gh = Int(Float(img.height) / cellPx) + 1
    var zbuf = [Float](repeating: .infinity, count: gw * gh)
    var proj = [SIMD2<Float>](repeating: .zero, count: pts.count)
    var depth = [Float](repeating: 0, count: pts.count)
    let dir = pose.viewDir
    for (i, p) in pts.enumerated() {
      let uv = pose.project(p)
      proj[i] = uv
      let d = simd_dot(dir, p)
      depth[i] = d
      let gx = Int(uv.x / cellPx), gy = Int(uv.y / cellPx)
      guard gx >= 0, gy >= 0, gx < gw, gy < gh else { continue }
      if d < zbuf[gy * gw + gx] { zbuf[gy * gw + gx] = d }
    }
    func visible(_ i: Int) -> Bool {
      let uv = proj[i]
      let gx = Int(uv.x / cellPx), gy = Int(uv.y / cellPx)
      guard gx >= 0, gy >= 0, gx < gw, gy < gh else { return false }
      return depth[i] <= zbuf[gy * gw + gx] + 0.004
    }

    // Referenzfarben: Haut auf den Wangenknochen, Bart am Kinn
    var skin = SIMD3<Float>(repeating: 0), skinN: Float = 0
    var beard = SIMD3<Float>(repeating: 0), beardN: Float = 0
    var sampled = [SIMD3<Float>?](repeating: nil, count: pts.count)
    for (i, p) in pts.enumerated() where visible(i) {
      guard let c = img.ycc(at: proj[i]) else { continue }
      sampled[i] = c
      let ax = abs(p.x)
      if ax > 0.035, ax < 0.055, p.y > 0.0, p.y < 0.022, p.z > 0.02 { skin += c; skinN += 1 }
      if ax < 0.015, p.y < -0.058, p.y > -0.085, p.z > 0.02 { beard += c; beardN += 1 }
    }
    guard skinN >= 15, beardN >= 15 else { throw PhotoError.badFit }
    skin /= skinN
    beard /= beardN
    let wv = SIMD3<Float>(1, 1.6, 1.6)
    func dist(_ a: SIMD3<Float>, _ b: SIMD3<Float>) -> Float { simd_length((a - b) * wv) }

    var classes = [Int8](repeating: -1, count: pts.count)
    var updated = 0
    lock.lock()
    for i in 0..<pts.count where Self.inBeardZone(pts[i]) {
      guard let c = sampled[i] else { continue }
      let ds = dist(c, skin), db = dist(c, beard)
      let pBeard = ds / (ds + db + 1e-3)
      beardSum[i] += pBeard
      beardCount[i] += 1
      classes[i] = pBeard >= 0.5 ? 1 : 0
      updated += 1
    }
    lock.unlock()

    // Vorschau: Foto mit erkanntem Bart (grün) und Grenze des Ziel Barts (gelb)
    let target = targetClasses()
    let preview = Self.renderPreview(base: upright, proj: proj, classes: classes, target: target,
                                     flipped: fit.flipped, width: img.width)
    let id = UUID().uuidString
    let previewURL = file("preview_\(id).jpg")
    try preview?.jpegData(compressionQuality: 0.8)?.write(to: previewURL)

    let entry: [String: Any] = ["id": id, "preview": previewURL.path, "points": updated,
                                "mirrored": fit.flipped, "fit": Double(pose.residual),
                                "date": ISO8601DateFormatter().string(from: Date())]
    try locked {
      try Self.writeFloats(beardSum, to: file("beard_sum.bin"))
      try Self.writeFloats(beardCount, to: file("beard_count.bin"))
      photos.append(entry)
      try savePhotosList()
    }
    return entry
  }

  private static func renderPreview(base: CGImage, proj: [SIMD2<Float>], classes: [Int8], target: [UInt8],
                                    flipped: Bool, width: Int) -> UIImage? {
    let size = CGSize(width: base.width, height: base.height)
    let renderer = UIGraphicsImageRenderer(size: size)
    return renderer.image { ctx in
      UIImage(cgImage: base).draw(in: CGRect(origin: .zero, size: size))
      let g = ctx.cgContext
      let r: CGFloat = max(1.2, size.width / 600)
      for i in 0..<proj.count where classes[i] >= 0 || target[i] == 3 {
        let y = CGFloat(proj[i].y)
        let x = flipped ? CGFloat(width) - CGFloat(proj[i].x) : CGFloat(proj[i].x)
        if target[i] == 3 {
          g.setFillColor(UIColor(red: 1, green: 0.85, blue: 0.1, alpha: 0.95).cgColor)
        } else if classes[i] == 1 {
          g.setFillColor(UIColor(red: 0.2, green: 0.85, blue: 0.4, alpha: 0.35).cgColor)
        } else { continue }
        g.fillEllipse(in: CGRect(x: x - r, y: y - r, width: 2 * r, height: 2 * r))
      }
    }
  }

  /// Lädt ein Bild aufrecht (EXIF Ausrichtung angewendet) und verkleinert es.
  static func loadUpright(path: String, maxSide: CGFloat) -> CGImage? {
    let clean = path.hasPrefix("file://") ? (URL(string: path)?.path ?? path) : path
    guard let ui = UIImage(contentsOfFile: clean) else { return nil }
    let scale = min(1, maxSide / max(ui.size.width, ui.size.height))
    let size = CGSize(width: (ui.size.width * scale).rounded(), height: (ui.size.height * scale).rounded())
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1
    return UIGraphicsImageRenderer(size: size, format: format).image { _ in
      ui.draw(in: CGRect(origin: .zero, size: size))
    }.cgImage
  }

  // MARK: Dateien

  static func writeVec3(_ v: [SIMD3<Float>], to url: URL) throws {
    var flat = [Float](); flat.reserveCapacity(v.count * 3)
    for p in v { flat.append(p.x); flat.append(p.y); flat.append(p.z) }
    try writeFloats(flat, to: url)
  }
  static func readVec3(_ url: URL) -> [SIMD3<Float>] {
    let f = readFloats(url)
    return stride(from: 0, to: f.count - 2, by: 3).map { SIMD3<Float>(f[$0], f[$0 + 1], f[$0 + 2]) }
  }
  static func writeFloats(_ v: [Float], to url: URL) throws {
    try v.withUnsafeBufferPointer { Data(buffer: $0) }.write(to: url)
  }
  static func readFloats(_ url: URL) -> [Float] {
    guard let d = try? Data(contentsOf: url) else { return [] }
    return d.withUnsafeBytes { Array($0.bindMemory(to: Float.self)) }
  }
  static func writeColors(_ v: [SIMD3<UInt8>], to url: URL) throws {
    var flat = [UInt8](); flat.reserveCapacity(v.count * 3)
    for c in v { flat.append(c.x); flat.append(c.y); flat.append(c.z) }
    try Data(flat).write(to: url)
  }
  static func readColors(_ url: URL) -> [SIMD3<UInt8>] {
    guard let d = try? Data(contentsOf: url) else { return [] }
    let b = [UInt8](d)
    return stride(from: 0, to: b.count - 2, by: 3).map { SIMD3<UInt8>(b[$0], b[$0 + 1], b[$0 + 2]) }
  }
}

// MARK: - Kopfpose aus 2D/3D Punktpaaren (skalierte Orthografie)

struct AffinePose {
  var r1: SIMD3<Float>
  var r2: SIMD3<Float>
  var s: Float
  var t: SIMD2<Float>
  var residual: Float

  func project(_ x: SIMD3<Float>) -> SIMD2<Float> {
    SIMD2<Float>(s * simd_dot(r1, x), s * simd_dot(r2, x)) + t
  }

  /// Blickrichtung der Kamera im Kopfkoordinatensystem (Bild x rechts, y unten, z in die Szene).
  var viewDir: SIMD3<Float> { simd_normalize(simd_cross(r1, r2)) }

  static func fit(_ X: [SIMD3<Float>], _ P: [SIMD2<Float>]) -> AffinePose? {
    let n = X.count
    guard n >= 6, P.count == n else { return nil }
    let cX = X.reduce(SIMD3<Float>(repeating: 0), +) / Float(n)
    let cP = P.reduce(SIMD2<Float>(repeating: 0), +) / Float(n)
    var xxt = simd_float3x3(0)
    var a1 = SIMD3<Float>(repeating: 0), a2 = SIMD3<Float>(repeating: 0)
    for i in 0..<n {
      let x = X[i] - cX, q = P[i] - cP
      xxt += simd_float3x3(columns: (x * x.x, x * x.y, x * x.z))
      a1 += q.x * x
      a2 += q.y * x
    }
    guard abs(xxt.determinant) > 1e-12 else { return nil }
    let inv = xxt.inverse
    let row1 = inv * a1, row2 = inv * a2
    let l1 = simd_length(row1), l2 = simd_length(row2)
    guard l1 > 0, l2 > 0 else { return nil }
    let r1 = row1 / l1
    var r2 = row2 - simd_dot(row2, r1) * r1
    guard simd_length(r2) > 1e-6 else { return nil }
    r2 = simd_normalize(r2)
    let s = (l1 + l2) / 2
    let t = cP - SIMD2<Float>(s * simd_dot(r1, cX), s * simd_dot(r2, cX))
    var pose = AffinePose(r1: r1, r2: r2, s: s, t: t, residual: 0)
    var err: Float = 0, spread: Float = 0
    for i in 0..<n {
      err += simd_length_squared(pose.project(X[i]) - P[i])
      spread += simd_length_squared(P[i] - cP)
    }
    pose.residual = sqrt(err / Float(n)) / max(1e-3, sqrt(spread / Float(n)))
    return pose
  }
}

// MARK: - Vision Gesichtspunkte

enum FaceLandmarkDetector {
  /// 76 Gesichtspunkte in Pixelkoordinaten des Bildes (Ursprung oben links).
  static func detect(_ image: CGImage) -> (points: [CGPoint], confidence: Float)? {
    let req = VNDetectFaceLandmarksRequest()
    req.constellation = .constellation76Points
    let handler = VNImageRequestHandler(cgImage: image, orientation: .up, options: [:])
    do { try handler.perform([req]) } catch { return nil }
    guard let faces = req.results, !faces.isEmpty else { return nil }
    let face = faces.max { $0.boundingBox.width * $0.boundingBox.height < $1.boundingBox.width * $1.boundingBox.height }!
    guard let all = face.landmarks?.allPoints else { return nil }
    let w = CGFloat(image.width), h = CGFloat(image.height)
    let pts = all.pointsInImage(imageSize: CGSize(width: w, height: h)).map { CGPoint(x: $0.x, y: h - $0.y) }
    guard pts.count == 76 else { return nil }
    return (pts, face.confidence)
  }

  /// Sucht das Gesicht im rohen Kamerabild (Sensor Ausrichtung) und gibt die Punkte in dessen
  /// Pixelkoordinaten zurück (Ursprung oben links). Probiert die vier Drehungen.
  static func detectInCameraBuffer(_ pb: CVPixelBuffer, context: CIContext) -> [CGPoint]? {
    let raw = CIImage(cvPixelBuffer: pb)
    let rawH = raw.extent.height
    var best: (pts: [CGPoint], conf: Float)?
    for o in [CGImagePropertyOrientation.right, .left, .up, .down] {
      let oriented = raw.oriented(o)
      let ext = oriented.extent
      guard let cg = context.createCGImage(oriented, from: ext), let det = detect(cg) else { continue }
      let inv = raw.orientationTransform(for: o).inverted()
      let mapped = det.points.map { p -> CGPoint in
        let ci = CGPoint(x: p.x + ext.origin.x, y: (ext.height - p.y) + ext.origin.y)
        let r = ci.applying(inv)
        return CGPoint(x: r.x, y: rawH - r.y)
      }
      if best == nil || det.confidence > best!.conf { best = (mapped, det.confidence) }
    }
    return best?.pts
  }
}

// MARK: - Einfaches RGBA Bild für Pixelzugriff

struct RGBAImage {
  let width: Int
  let height: Int
  let data: [UInt8]

  init?(cgImage: CGImage, flipHorizontal: Bool) {
    width = cgImage.width
    height = cgImage.height
    var buf = [UInt8](repeating: 0, count: width * height * 4)
    let ok: Bool = buf.withUnsafeMutableBytes { ptr in
      guard let ctx = CGContext(data: ptr.baseAddress, width: width, height: height, bitsPerComponent: 8,
                                bytesPerRow: width * 4, space: CGColorSpaceCreateDeviceRGB(),
                                bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return false }
      if flipHorizontal {
        ctx.translateBy(x: CGFloat(width), y: 0)
        ctx.scaleBy(x: -1, y: 1)
      }
      ctx.draw(cgImage, in: CGRect(x: 0, y: 0, width: width, height: height))
      return true
    }
    guard ok else { return nil }
    data = buf
  }

  func makeCGImage() -> CGImage? {
    let provider = CGDataProvider(data: Data(data) as CFData)
    return provider.flatMap {
      CGImage(width: width, height: height, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: width * 4,
              space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.premultipliedLast.rawValue),
              provider: $0, decode: nil, shouldInterpolate: false, intent: .defaultIntent)
    }
  }

  /// Farbe als Y, Cb, Cr (0...255) am Bildpunkt, Mittel über 3x3 Pixel.
  func ycc(at uv: SIMD2<Float>) -> SIMD3<Float>? {
    let cx = Int(uv.x), cy = Int(uv.y)
    guard cx >= 1, cy >= 1, cx < width - 1, cy < height - 1 else { return nil }
    var rgb = SIMD3<Float>(repeating: 0)
    for dy in -1...1 {
      for dx in -1...1 {
        let o = ((cy + dy) * width + (cx + dx)) * 4
        rgb += SIMD3<Float>(Float(data[o]), Float(data[o + 1]), Float(data[o + 2]))
      }
    }
    rgb /= 9
    let y = 0.299 * rgb.x + 0.587 * rgb.y + 0.114 * rgb.z
    let cb = 128 - 0.168736 * rgb.x - 0.331264 * rgb.y + 0.5 * rgb.z
    let cr = 128 + 0.5 * rgb.x - 0.418688 * rgb.y - 0.081312 * rgb.z
    return SIMD3<Float>(y, cb, cr)
  }
}

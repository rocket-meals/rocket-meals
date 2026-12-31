import ARKit
import SceneKit

/// Allgemeine Overlay Schicht für das Live Gesicht. Positionen, Farben und Größen kommen komplett aus
/// JavaScript, damit Linien und Logik per OTA angepasst werden können, ohne neuen nativen Build.
///
/// Punktformat (je 7 Zahlen): [typ, a, b, c, d, e, f]
///   typ 1: Punkt auf dem ARKit Gesichtsnetz. a, b, c sind Eckpunkt Indizes, d, e, f deren Gewichte.
///          Der Punkt verformt sich mit dem Gesicht (Mund, Kiefer).
///   typ 0: fester Punkt im Kopfanker System, a, b, c = x, y, z in Metern (z. B. Hals unter dem Netz).
struct FacePoint: Sendable {
  var mesh: Bool
  var a: Int32, b: Int32, c: Int32
  var w: SIMD3<Float>
  var p: SIMD3<Float>
}

enum FacePoints {
  static func parse(_ v: [Double]) -> [FacePoint] {
    var out: [FacePoint] = []
    out.reserveCapacity(v.count / 7)
    var k = 0
    while k + 6 < v.count {
      if v[k] >= 0.5 {
        out.append(FacePoint(mesh: true, a: Int32(v[k + 1]), b: Int32(v[k + 2]), c: Int32(v[k + 3]),
                             w: SIMD3(Float(v[k + 4]), Float(v[k + 5]), Float(v[k + 6])), p: .zero))
      } else {
        out.append(FacePoint(mesh: false, a: 0, b: 0, c: 0, w: .zero,
                             p: SIMD3(Float(v[k + 1]), Float(v[k + 2]), Float(v[k + 3]))))
      }
      k += 7
    }
    return out
  }

  /// Position (Kopfanker System) und Normale eines Punkts für die aktuellen Netz Eckpunkte.
  static func resolve(_ fp: FacePoint, _ verts: UnsafeBufferPointer<SIMD3<Float>>) -> (p: SIMD3<Float>, n: SIMD3<Float>?) {
    guard fp.mesh else { return (fp.p, nil) }
    let n = verts.count
    guard Int(fp.a) < n, Int(fp.b) < n, Int(fp.c) < n, fp.a >= 0, fp.b >= 0, fp.c >= 0 else { return (.zero, nil) }
    let va = verts[Int(fp.a)], vb = verts[Int(fp.b)], vc = verts[Int(fp.c)]
    let p = va * fp.w.x + vb * fp.w.y + vc * fp.w.z
    var nn = simd_cross(vb - va, vc - va)
    let len = simd_length(nn)
    if len < 1e-9 { return (p, nil) }
    nn /= len
    // nach außen zeigen lassen (weg vom ungefähren Kopfmittelpunkt)
    if simd_dot(nn, p - SIMD3<Float>(0, 0, -0.06)) < 0 { nn = -nn }
    return (p, nn)
  }

  static func colors(_ v: [Double], count: Int) -> [SIMD4<Float>] {
    if v.count >= count * 4 {
      return (0..<count).map { SIMD4(Float(v[$0 * 4]), Float(v[$0 * 4 + 1]), Float(v[$0 * 4 + 2]), Float(v[$0 * 4 + 3])) }
    }
    let c = v.count >= 4 ? SIMD4(Float(v[0]), Float(v[1]), Float(v[2]), Float(v[3])) : SIMD4<Float>(1, 1, 0, 1)
    return Array(repeating: c, count: count)
  }
}

final class OverlayLayer: @unchecked Sendable {
  let id: String
  var points: [FacePoint]
  var colors: [SIMD4<Float>]
  var sizeM: Float
  var maxPx: Float
  var offsetM: Float
  /// "points" (Vorgabe) oder "triangles": je drei Punkte bilden ein gefülltes Dreieck (für Flächen)
  var triangles: Bool
  let node = SCNNode()
  let material: SCNMaterial

  init(id: String, points: [FacePoint], colors: [SIMD4<Float>], sizeM: Float, maxPx: Float, offsetM: Float, onTop: Bool, triangles: Bool, doubleSided: Bool) {
    self.triangles = triangles
    self.id = id
    self.points = points
    self.colors = colors
    self.sizeM = sizeM
    self.maxPx = maxPx
    self.offsetM = offsetM
    let m = SCNMaterial()
    m.lightingModel = .constant
    m.diffuse.contents = UIColor.white
    m.writesToDepthBuffer = false
    m.readsFromDepthBuffer = !onTop
    m.blendMode = .alpha
    m.isDoubleSided = doubleSided
    material = m
    node.renderingOrder = triangles ? 5 : 10
  }
}

/// Hält die Schichten. Gesetzt auf dem Main Thread, gezeichnet auf dem SceneKit Render Thread.
final class FaceOverlayStore: @unchecked Sendable {
  private let lock = NSLock()
  private var layers: [OverlayLayer] = []

  func replace(with specs: [[String: Any]]) -> (old: [SCNNode], new: [SCNNode]) {
    var made: [OverlayLayer] = []
    for s in specs {
      let pts = FacePoints.parse((s["pts"] as? [Double]) ?? [])
      guard !pts.isEmpty else { continue }
      let cols = FacePoints.colors((s["colors"] as? [Double]) ?? [], count: pts.count)
      made.append(OverlayLayer(
        id: (s["id"] as? String) ?? "layer\(made.count)", points: pts, colors: cols,
        sizeM: Float((s["sizeM"] as? Double) ?? 0.0015), maxPx: Float((s["maxPx"] as? Double) ?? 6),
        offsetM: Float((s["offsetM"] as? Double) ?? 0.001), onTop: (s["onTop"] as? Bool) ?? false,
        triangles: (s["primitive"] as? String) == "triangles", doubleSided: (s["doubleSided"] as? Bool) ?? false))
    }
    lock.lock()
    let old = layers.map { $0.node }
    layers = made
    lock.unlock()
    return (old, made.map { $0.node })
  }

  func setColors(id: String, values: [Double]) {
    lock.lock()
    defer { lock.unlock() }
    guard let l = layers.first(where: { $0.id == id }) else { return }
    l.colors = FacePoints.colors(values, count: l.points.count)
  }

  var isEmpty: Bool {
    lock.lock()
    defer { lock.unlock() }
    return layers.isEmpty
  }

  /// Render Thread: Punkte an das aktuelle Gesichtsnetz anpassen und neu aufbauen.
  func update(with geometry: ARFaceGeometry) {
    lock.lock()
    let current = layers
    let snapshot = current.map { ($0.points, $0.colors, $0.sizeM, $0.maxPx, $0.offsetM) }
    lock.unlock()
    let verts = geometry.vertices
    verts.withUnsafeBufferPointer { vb in
      for (k, layer) in current.enumerated() {
        let (pts, cols, sizeM, maxPx, offsetM) = snapshot[k]
        var pos = [SCNVector3]()
        pos.reserveCapacity(pts.count)
        for fp in pts {
          let r = FacePoints.resolve(fp, vb)
          let p = r.n.map { r.p + $0 * offsetM } ?? r.p
          pos.append(SCNVector3(p.x, p.y, p.z))
        }
        let vSrc = SCNGeometrySource(vertices: pos)
        let cData = cols.withUnsafeBufferPointer { Data(buffer: $0) }
        let cSrc = SCNGeometrySource(data: cData, semantic: .color, vectorCount: cols.count, usesFloatComponents: true,
                                     componentsPerVector: 4, bytesPerComponent: MemoryLayout<Float>.size,
                                     dataOffset: 0, dataStride: MemoryLayout<SIMD4<Float>>.stride)
        let idx = (0..<Int32(pos.count)).map { $0 }
        let el: SCNGeometryElement
        if layer.triangles {
          el = SCNGeometryElement(indices: Array(idx.prefix(idx.count / 3 * 3)), primitiveType: .triangles)
        } else {
          el = SCNGeometryElement(indices: idx, primitiveType: .point)
          el.pointSize = CGFloat(sizeM)
          el.minimumPointScreenSpaceRadius = 1
          el.maximumPointScreenSpaceRadius = CGFloat(maxPx)
        }
        let geo = SCNGeometry(sources: [vSrc, cSrc], elements: [el])
        geo.materials = [layer.material]
        layer.node.geometry = geo
      }
    }
  }
}

/// Misst die Kamerafarbe an frei wählbaren Gesichtspunkten (Format wie oben), z. B. um Haare in der
/// Rasierzone zu erkennen. Die Auswertung passiert in JavaScript.
enum FaceProbe {
  static func sample(points: [FacePoint], frame: ARFrame, face: ARFaceAnchor) -> [String: Any]? {
    let pb = frame.capturedImage
    guard CVPixelBufferGetPlaneCount(pb) >= 2 else { return nil }
    CVPixelBufferLockBaseAddress(pb, .readOnly)
    defer { CVPixelBufferUnlockBaseAddress(pb, .readOnly) }
    guard let yBase = CVPixelBufferGetBaseAddressOfPlane(pb, 0),
          let cBase = CVPixelBufferGetBaseAddressOfPlane(pb, 1) else { return nil }
    let w = CVPixelBufferGetWidthOfPlane(pb, 0), h = CVPixelBufferGetHeightOfPlane(pb, 0)
    let yRow = CVPixelBufferGetBytesPerRowOfPlane(pb, 0), cRow = CVPixelBufferGetBytesPerRowOfPlane(pb, 1)
    let cw = CVPixelBufferGetWidthOfPlane(pb, 1), ch = CVPixelBufferGetHeightOfPlane(pb, 1)

    // Tiefenbild zum Prüfen, ob ein Punkt verdeckt ist
    var depthMap: CVPixelBuffer?
    if let d = frame.capturedDepthData {
      depthMap = (d.depthDataType == kCVPixelFormatType_DepthFloat32 ? d : d.converting(toDepthDataType: kCVPixelFormatType_DepthFloat32)).depthDataMap
    }
    if let dm = depthMap { CVPixelBufferLockBaseAddress(dm, .readOnly) }
    defer { if let dm = depthMap { CVPixelBufferUnlockBaseAddress(dm, .readOnly) } }

    let camT = frame.camera.transform
    let camPos = SIMD3<Float>(camT.columns.3.x, camT.columns.3.y, camT.columns.3.z)
    let viewInv = camT.inverse
    let size = CGSize(width: w, height: h)
    var ys = [Int](), cbs = [Int](), crs = [Int](), vis = [Int]()
    ys.reserveCapacity(points.count)
    let ft = face.transform
    face.geometry.vertices.withUnsafeBufferPointer { vb in
      for fp in points {
        let r = FacePoints.resolve(fp, vb)
        let wp4 = ft * SIMD4<Float>(r.p.x, r.p.y, r.p.z, 1)
        let wp = SIMD3<Float>(wp4.x, wp4.y, wp4.z)
        var visible = true
        if let n = r.n {
          let nw4 = ft * SIMD4<Float>(n.x, n.y, n.z, 0)
          if simd_dot(SIMD3(nw4.x, nw4.y, nw4.z), simd_normalize(camPos - wp)) < 0.25 { visible = false }
        }
        let px = frame.camera.projectPoint(wp, orientation: .landscapeRight, viewportSize: size)
        let x = Int(px.x), y = Int(px.y)
        guard x >= 1, y >= 1, x < w - 1, y < h - 1 else {
          ys.append(0); cbs.append(0); crs.append(0); vis.append(0)
          continue
        }
        if visible, let dm = depthMap, let dBase = CVPixelBufferGetBaseAddress(dm) {
          let dw = CVPixelBufferGetWidth(dm), dh = CVPixelBufferGetHeight(dm), dRow = CVPixelBufferGetBytesPerRow(dm)
          let dx = min(dw - 1, x * dw / w), dy = min(dh - 1, y * dh / h)
          let d = (dBase + dy * dRow).assumingMemoryBound(to: Float32.self)[dx]
          let pc = viewInv * wp4
          if d.isFinite, d > 0, abs(Float(d) - (-pc.z)) > 0.025 { visible = false }
        }
        var sum = 0
        for oy in -1...1 {
          let line = (yBase + (y + oy) * yRow).assumingMemoryBound(to: UInt8.self)
          for ox in -1...1 { sum += Int(line[x + ox]) }
        }
        let cx = min(cw - 1, x / 2), cy = min(ch - 1, y / 2)
        let cl = (cBase + cy * cRow).assumingMemoryBound(to: UInt8.self)
        ys.append(sum / 9)
        cbs.append(Int(cl[cx * 2]))
        crs.append(Int(cl[cx * 2 + 1]))
        vis.append(visible ? 1 : 0)
      }
    }
    return ["y": ys, "cb": cbs, "cr": crs, "vis": vis,
            "light": Int(frame.lightEstimate?.ambientIntensity ?? -1), "t": frame.timestamp]
  }

  static func mesh(_ g: ARFaceGeometry) -> [String: Any] {
    ["vertices": g.vertices.flatMap { [Double($0.x), Double($0.y), Double($0.z)] },
     "uvs": g.textureCoordinates.flatMap { [Double($0.x), Double($0.y)] },
     "triangles": g.triangleIndices.map { Int($0) }]
  }
}

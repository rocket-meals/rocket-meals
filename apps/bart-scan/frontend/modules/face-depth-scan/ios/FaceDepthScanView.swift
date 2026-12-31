import ExpoModulesCore
import ARKit
import SceneKit
import Metal
import AVFoundation
import CoreImage
import ImageIO

/// Eine Aufnahme: Tiefenpunkte und ARKit Gesichtsnetz, beides im Kopf-Koordinatensystem (Meter).
/// Kopf-Koordinatensystem = ARFaceAnchor: Ursprung etwa Kopfmitte hinter der Nase,
/// +x zur linken Gesichtshälfte der Person, +y nach oben, +z aus dem Gesicht heraus.
struct ScanCapture: @unchecked Sendable {
  let pose: String
  let yaw: Double
  let pitch: Double
  let faceTransform: simd_float4x4
  let cameraTransform: simd_float4x4
  let points: [SIMD3<Float>]
  let colors: [SIMD3<UInt8>]
  let faceVertices: [SIMD3<Float>]
}

class FaceDepthScanView: ExpoView, ARSessionDelegate {
  let sceneView = ARSCNView()
  let onPose = EventDispatcher()
  let onStatus = EventDispatcher()
  let onProbe = EventDispatcher()

  // Allgemeines Overlay (Punkte und Linien auf dem Gesicht) und Farbmessung, beides aus JavaScript gesteuert
  let overlayStore = FaceOverlayStore()
  private var overlayNodes: [SCNNode] = []
  private var probePoints: [FacePoint] = []
  private var probeIntervalS: Double = 0
  private var lastProbe: TimeInterval = 0
  private var lastFaceGeometry: ARFaceGeometry?

  private(set) var captures: [ScanCapture] = []
  private var faceIndices: [Int16] = []
  private var latestDepthFrame: ARFrame?
  private var lastPoseEmit: TimeInterval = 0
  private let work = DispatchQueue(label: "de.baumgartner.facedepthscan", qos: .userInitiated)
  private let ciContext = CIContext()
  /// 3D Lage der 76 Vision Gesichtspunkte im Kopfsystem, aus der ersten Frontal Aufnahme.
  private var landmarks3D: [SIMD3<Float>?]?
  private var landmarksPending = false

  // Anzeige: "scan" (Drahtgitter) oder "beard" (Bartlinie aus dem Profil)
  private var mode = "scan"
  private var faceRoot: SCNNode?
  private var faceGeoNode: SCNNode?
  private var overlayNode: SCNNode?
  private var sceneDelegate: FaceSceneDelegate?

  // Live Vorschau des Tiefenbilds (TrueDepth) und Diagnose
  private let depthView = UIImageView()
  private var depthBusy = false
  private var lastDepthRender: TimeInterval = 0
  private var frameCount = 0
  private var depthCount = 0
  private var lastDebug: TimeInterval = 0
  private var lastTrackingState = "unbekannt"
  private var lastFaceTracked = false
  private var depthPreview = "small" // small, large, off
  private var lastDepthValid: Double = -1
  private var lastCenterCm: Int = -1
  private var lastDepthImageOk = false
  private var lastDepthSize = "-"
  private let depthLargeView = UIImageView()
  private var depthMinM: Float = 0.2
  private var depthMaxM: Float = 0.8

  // Tiefen Aufnahme (ohne Gesichtserkennung, auch im Dunkeln)
  private var recording = false
  private var recStart: TimeInterval = 0
  private var recDuration: TimeInterval = 10
  private var recLast: TimeInterval = 0
  private var recFrames: [[String: Any]] = []
  private var recData = Data()
  private var recColor = Data()
  private var recW = 0
  private var recH = 0
  private var recPromise: Promise?

  // Filter für Punkte relativ zum Kopf (Meter)
  /// Alle Scan Parameter kommen per Prop aus JavaScript (per OTA änderbar), hier nur die Vorgaben.
  private(set) var config = ScanConfig()

  func setConfig(_ dict: [String: Double]) {
    config = ScanConfig(dict)
  }

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    clipsToBounds = true
    backgroundColor = .black
    sceneView.frame = bounds
    sceneView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    let sd = FaceSceneDelegate(device: sceneView.device, overlay: overlayStore)
    sd.owner = self
    sceneDelegate = sd
    sceneView.delegate = sd
    sceneView.session.delegate = self
    sceneView.session.delegateQueue = .main
    sceneView.automaticallyUpdatesLighting = true
    addSubview(sceneView)
    depthView.contentMode = .scaleAspectFit
    depthView.backgroundColor = UIColor(red: 0.1, green: 0.1, blue: 0.2, alpha: 0.85)
    depthView.layer.cornerRadius = 8
    depthView.layer.borderColor = UIColor(red: 0.3, green: 0.64, blue: 1, alpha: 1).cgColor
    depthView.layer.borderWidth = 2
    depthView.clipsToBounds = true
    addSubview(depthView)
    depthLargeView.contentMode = .scaleAspectFit
    depthLargeView.backgroundColor = UIColor(red: 0.05, green: 0.05, blue: 0.1, alpha: 1)
    depthLargeView.isHidden = true
    addSubview(depthLargeView)
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    // Fabric setzt nur unseren Rahmen, die AR Ansicht muss ihm selbst folgen
    sceneView.frame = bounds
    layoutDepthView()
  }

  private func layoutDepthView() {
    // Zwei getrennte Ansichten statt eine umzuformen: das Vollbild bleibt immer formatfüllend
    let w: CGFloat = 150, h: CGFloat = 200
    depthView.frame = CGRect(x: bounds.width - w - 12, y: 56, width: w, height: h)
    depthLargeView.frame = CGRect(origin: .zero, size: bounds.size)
    let visible = mode == "scan"
    depthView.isHidden = !(visible && depthPreview == "small")
    depthLargeView.isHidden = !(visible && depthPreview == "large")
    bringSubviewToFront(depthLargeView)
    bringSubviewToFront(depthView)
  }

  func setDepthRange(_ cm: [Double]) {
    guard cm.count == 2, cm[1] > cm[0] else { return }
    depthMinM = Float(cm[0]) / 100
    depthMaxM = Float(cm[1]) / 100
  }

  // MARK: Tiefen Aufnahme

  func startRecording(seconds: Double, promise: Promise) {
    guard !recording else { promise.reject("E_BUSY", "Aufnahme läuft schon"); return }
    recording = true
    recStart = 0
    recLast = 0
    recDuration = max(2, min(90, seconds))
    recFrames = []
    recData = Data()
    recColor = Data()
    recPromise = promise
  }

  func stopRecording() {
    if recording { finishRecording() }
  }

  private func recordFrame(_ frame: ARFrame, depth: AVDepthData) {
    if recStart == 0 { recStart = frame.timestamp }
    let elapsed = frame.timestamp - recStart
    if elapsed >= recDuration { finishRecording(); return }
    guard frame.timestamp - recLast >= config.recIntervalS else { return }
    recLast = frame.timestamp
    let d32 = depth.depthDataType == kCVPixelFormatType_DepthFloat32
      ? depth : depth.converting(toDepthDataType: kCVPixelFormatType_DepthFloat32)
    let map = d32.depthDataMap
    CVPixelBufferLockBaseAddress(map, .readOnly)
    defer { CVPixelBufferUnlockBaseAddress(map, .readOnly) }
    guard let base = CVPixelBufferGetBaseAddress(map) else { return }
    let w = CVPixelBufferGetWidth(map), h = CVPixelBufferGetHeight(map), row = CVPixelBufferGetBytesPerRow(map)
    let step = config.recStep
    let ow = w / step, oh = h / step
    recW = ow
    recH = oh
    var mm = [UInt16](repeating: 0, count: ow * oh)
    for y in 0..<oh {
      let line = (base + y * step * row).assumingMemoryBound(to: Float32.self)
      for x in 0..<ow {
        let d = line[x * step]
        if d.isFinite, d > config.recMinM, d < config.recMaxM { mm[y * ow + x] = UInt16(d * 1000) }
      }
    }
    mm.withUnsafeBufferPointer { recData.append(Data(buffer: $0)) }
    // Intrinsik auf die Aufnahme Auflösung skalieren
    let K = frame.camera.intrinsics, res = frame.camera.imageResolution
    let sx = Float(ow) / Float(res.width), sy = Float(oh) / Float(res.height)
    func mat(_ m: simd_float4x4) -> [Double] {
      [m.columns.0, m.columns.1, m.columns.2, m.columns.3].flatMap { [Double($0.x), Double($0.y), Double($0.z), Double($0.w)] }
    }
    var entry: [String: Any] = [
      "t": elapsed, "fx": Double(K[0][0] * sx), "fy": Double(K[1][1] * sy),
      "cx": Double(K[2][0] * sx), "cy": Double(K[2][1] * sy),
      "camera_transform": mat(frame.camera.transform),
    ]
    if let face = frame.anchors.compactMap({ $0 as? ARFaceAnchor }).first, face.isTracked {
      entry["face_transform"] = mat(face.transform)
    }
    // Farbbild zum Tiefenbild (gleiche Blickrichtung, gleicher Ausschnitt), für die Textur des Kopfmodells
    if config.recColorW > 0 {
      let img = CIImage(cvPixelBuffer: frame.capturedImage)
      let s = CGFloat(config.recColorW) / img.extent.width
      let scaled = img.transformed(by: CGAffineTransform(scaleX: s, y: s))
      if let cs = CGColorSpace(name: CGColorSpace.sRGB),
         let jpg = ciContext.jpegRepresentation(
           of: scaled, colorSpace: cs,
           options: [CIImageRepresentationOption(rawValue: kCGImageDestinationLossyCompressionQuality as String): config.recJpegQ]) {
        let cs2 = Float(s)
        entry["color_offset"] = recColor.count
        entry["color_length"] = jpg.count
        entry["color_width"] = Int((img.extent.width * s).rounded())
        entry["color_height"] = Int((img.extent.height * s).rounded())
        entry["color_fx"] = Double(K[0][0] * cs2)
        entry["color_fy"] = Double(K[1][1] * cs2)
        entry["color_cx"] = Double(K[2][0] * cs2)
        entry["color_cy"] = Double(K[2][1] * cs2)
        recColor.append(jpg)
      }
    }
    recFrames.append(entry)
    onStatus(["status": "recording", "elapsed": elapsed, "duration": recDuration, "frames": recFrames.count])
  }

  private func finishRecording() {
    recording = false
    let frames = recFrames, data = recData, color = recColor, w = recW, h = recH
    let promise = recPromise
    recPromise = nil
    recFrames = []
    recData = Data()
    recColor = Data()
    guard let p = promise else { return }
    guard !frames.isEmpty else { p.reject("E_EMPTY", "Keine Tiefenbilder aufgenommen"); return }
    work.async {
      do {
        let fmt = DateFormatter()
        fmt.dateFormat = "yyyy-MM-dd_HH-mm-ss"
        let docs = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
        let dir = docs.appendingPathComponent("depth-recordings", isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let name = "bart-tiefe_\(fmt.string(from: Date()))"
        let bin = dir.appendingPathComponent(name + ".bin")
        let packed = (try? (data as NSData).compressed(using: .zlib) as Data) ?? data
        try packed.write(to: bin)
        var files = [bin.path]
        var colorName: String? = nil
        if !color.isEmpty {
          let rgb = dir.appendingPathComponent(name + ".rgb.bin")
          try color.write(to: rgb)
          files.append(rgb.path)
          colorName = rgb.lastPathComponent
        }
        var meta: [String: Any] = [
          "format": colorName == nil ? "bart-depth-recording-v1" : "bart-depth-recording-v2",
          "created": ISO8601DateFormatter().string(from: Date()),
          "device": "iPhone TrueDepth",
          "width": w, "height": h,
          "data_file": bin.lastPathComponent,
          "data_encoding": packed.count == data.count ? "uint16le_mm" : "zlib_raw_deflate(uint16le_mm)",
          "units": "Tiefe in Millimeter pro Pixel, 0 = ungültig. Intrinsik in Pixeln dieser Auflösung. Matrizen spaltenweise, Meter, ARKit Welt.",
          "frames": frames,
        ]
        if let cn = colorName {
          meta["color_file"] = cn
          meta["color_encoding"] = "jpeg aneinandergehängt, je Bild color_offset und color_length in Bytes, Intrinsik color_fx usw. in Pixeln des Farbbilds"
        }
        let json = dir.appendingPathComponent(name + ".json")
        try JSONSerialization.data(withJSONObject: meta, options: [.prettyPrinted]).write(to: json)
        let total = packed.count + color.count
        DispatchQueue.main.async {
          p.resolve(["files": [json.path] + files, "frames": frames.count, "bytes": total])
        }
      } catch {
        DispatchQueue.main.async { p.reject("E_WRITE", error.localizedDescription) }
      }
    }
  }

  func setDepthPreview(_ value: String) {
    depthPreview = value
    layoutDepthView()
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    if window != nil { start() } else { sceneView.session.pause() }
  }

  private func start() {
    guard ARFaceTrackingConfiguration.isSupported else {
      onStatus(["status": "unsupported"])
      return
    }
    let cfg = ARFaceTrackingConfiguration()
    cfg.maximumNumberOfTrackedFaces = 1
    cfg.isLightEstimationEnabled = true
    sceneView.session.run(cfg, options: [.resetTracking, .removeExistingAnchors])
    onStatus(["status": "running"])
  }

  // MARK: Gesichtsnetz (Knoten kommen vom FaceSceneDelegate auf dem Render Thread)

  func attachFaceNodes(root: SCNNode, geoNode: SCNNode) {
    faceRoot = root
    faceGeoNode = geoNode
    for n in overlayNodes { root.addChildNode(n) }
    applyMode()
  }

  // MARK: Overlay und Farbmessung (Daten kommen aus JavaScript)

  func setFaceLayers(_ specs: [[String: Any]]) {
    let r = overlayStore.replace(with: specs)
    for n in r.old { n.removeFromParentNode() }
    overlayNodes = r.new
    for n in r.new {
      n.isHidden = mode != "overlay"
      faceRoot?.addChildNode(n)
    }
  }

  func setLayerColors(id: String, colors: [Double]) {
    overlayStore.setColors(id: id, values: colors)
  }

  func setProbe(_ value: [String: Any]) {
    probePoints = FacePoints.parse((value["pts"] as? [Double]) ?? [])
    probeIntervalS = (value["intervalS"] as? Double) ?? 0
  }

  // MARK: Rohdaten für JavaScript (Punktwolke, Standbild). Die Auswertung passiert in JS.

  nonisolated static func cloudPayload(points: [SIMD3<Float>], colors: [SIMD3<UInt8>], maxPoints: Int) -> [String: Any] {
    let n = min(points.count, colors.count)
    let stride = max(1, maxPoints > 0 ? Int((Double(n) / Double(maxPoints)).rounded(.up)) : 1)
    var pos = [Float]()
    var col = [UInt8]()
    pos.reserveCapacity(n / stride * 3 + 3)
    col.reserveCapacity(n / stride * 3 + 3)
    var i = 0
    while i < n {
      let p = points[i], c = colors[i]
      pos.append(p.x); pos.append(p.y); pos.append(p.z)
      col.append(c.x); col.append(c.y); col.append(c.z)
      i += stride
    }
    return ["count": pos.count / 3,
            "positions": pos.withUnsafeBufferPointer { Data(buffer: $0) }.base64EncodedString(),
            "colors": Data(col).base64EncodedString(),
            "format": "positions: float32 little endian xyz in Metern (Kopfanker), colors: uint8 rgb, beides base64"]
  }

  /// Punktwolke des aktuellen Tiefenbilds im Kopfanker System. Optionen: nearM, farM, headRadiusM, maxPoints.
  func captureCloud(options: [String: Double], promise: Promise) {
    guard let frame = latestDepthFrame ?? sceneView.session.currentFrame,
          let face = frame.anchors.compactMap({ $0 as? ARFaceAnchor }).first, face.isTracked else {
      promise.reject("E_NO_FACE", "Kein Tiefenbild mit erkanntem Gesicht")
      return
    }
    var cfg = config
    if let v = options["nearM"] { cfg.scanMinM = Float(v) }
    if let v = options["farM"] { cfg.scanMaxM = Float(v) }
    if let v = options["headRadiusM"] { cfg.headRadiusM = Float(v) }
    if let v = options["neckMinYM"] { cfg.neckMinYM = Float(v) }
    let maxPoints = Int(options["maxPoints"] ?? 0)
    let angles = Self.pose(face: face.transform, camera: frame.camera.transform)
    func mat(_ m: simd_float4x4) -> [Double] {
      [m.columns.0, m.columns.1, m.columns.2, m.columns.3].flatMap { [Double($0.x), Double($0.y), Double($0.z), Double($0.w)] }
    }
    let ft = mat(face.transform), ct = mat(frame.camera.transform)
    work.async {
      guard let cap = self.process(frame: frame, face: face, pose: "cloud", yaw: angles.yaw, pitch: angles.pitch, cfg: cfg) else {
        DispatchQueue.main.async { promise.reject("E_PROCESS", "Tiefenbild konnte nicht gelesen werden") }
        return
      }
      var r = Self.cloudPayload(points: cap.points, colors: cap.colors, maxPoints: maxPoints)
      r["yaw"] = angles.yaw
      r["pitch"] = angles.pitch
      r["face_transform"] = ft
      r["camera_transform"] = ct
      r["vertices"] = cap.faceVertices.flatMap { [Double($0.x), Double($0.y), Double($0.z)] }
      DispatchQueue.main.async { promise.resolve(r) }
    }
  }

  /// Standbild der Kameraansicht (ohne Overlay) plus Projektion Kopfanker -> Bild, damit JS darauf zeichnen kann.
  func snapshot(promise: Promise) {
    guard let root = faceRoot, let g = lastFaceGeometry, let pov = sceneView.pointOfView, let cam = pov.camera else {
      promise.reject("E_NO_FACE", "Noch kein Gesicht erkannt")
      return
    }
    let hidden = overlayNodes.map { $0.isHidden }
    let geoHidden = faceGeoNode?.isHidden ?? false
    overlayNodes.forEach { $0.isHidden = true }
    overlayNode?.isHidden = true
    faceGeoNode?.isHidden = true
    let image = sceneView.snapshot()
    for (k, n) in overlayNodes.enumerated() { n.isHidden = hidden[k] }
    overlayNode?.isHidden = false
    faceGeoNode?.isHidden = geoHidden
    let mvp = simd_float4x4(cam.projectionTransform) * pov.simdWorldTransform.inverse * root.simdWorldTransform
    let w = Double(sceneView.bounds.width), h = Double(sceneView.bounds.height)
    var v2 = [Double]()
    for v in g.vertices {
      let wp = root.simdConvertPosition(v, to: nil)
      let sp = sceneView.projectPoint(SCNVector3(wp.x, wp.y, wp.z))
      v2.append(Double(sp.x) / w)
      v2.append(Double(sp.y) / h)
    }
    let mesh = FaceProbe.mesh(g)
    let m = [mvp.columns.0, mvp.columns.1, mvp.columns.2, mvp.columns.3].flatMap { [Double($0.x), Double($0.y), Double($0.z), Double($0.w)] }
    work.async {
      guard let jpg = image.jpegData(compressionQuality: 0.85) else {
        DispatchQueue.main.async { promise.reject("E_IMAGE", "Standbild konnte nicht erzeugt werden") }
        return
      }
      let url = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
        .appendingPathComponent("bart-standbild-\(Int(Date().timeIntervalSince1970)).jpg")
      do { try jpg.write(to: url) } catch {
        DispatchQueue.main.async { promise.reject("E_WRITE", error.localizedDescription) }
        return
      }
      DispatchQueue.main.async {
        promise.resolve([
          "uri": url.absoluteString, "aspect": w / h,
          // Spaltenweise 4x4: Kopfanker (Meter) -> Clip. u = (x/w+1)/2, v = (1-y/w)/2 im Bild (0..1, v nach unten)
          "mvp": m,
          "vertices": mesh["vertices"] ?? [], "triangles": mesh["triangles"] ?? [],
          "vertices2d": v2,
        ])
      }
    }
  }

  func faceMesh(promise: Promise) {
    guard let g = lastFaceGeometry else {
      promise.reject("E_NO_FACE", "Noch kein Gesicht erkannt")
      return
    }
    promise.resolve(FaceProbe.mesh(g))
  }

  // MARK: Pose an JavaScript melden

  func session(_ session: ARSession, didUpdate frame: ARFrame) {
    let face = frame.anchors.compactMap { $0 as? ARFaceAnchor }.first
    frameCount += 1
    if let f = face, f.isTracked {
      lastFaceGeometry = f.geometry
      if probeIntervalS > 0, !probePoints.isEmpty, frame.capturedDepthData != nil,
         frame.timestamp - lastProbe >= probeIntervalS,
         let r = FaceProbe.sample(points: probePoints, frame: frame, face: f) {
        lastProbe = frame.timestamp
        onProbe(r)
      }
    }
    lastFaceTracked = face?.isTracked == true
    switch frame.camera.trackingState {
    case .normal: lastTrackingState = "normal"
    case .notAvailable: lastTrackingState = "nicht verfügbar"
    case .limited(let reason): lastTrackingState = "eingeschränkt (\(reason))"
    }
    if let depth = frame.capturedDepthData {
      depthCount += 1
      if face?.isTracked == true {
        latestDepthFrame = frame // nur das jeweils letzte Tiefenbild behalten
      }
      if recording { recordFrame(frame, depth: depth) }
      if mode == "scan", !depthBusy, frame.timestamp - lastDepthRender > config.previewIntervalS {
        depthBusy = true
        lastDepthRender = frame.timestamp
        let lo = depthMinM, hi = depthMaxM, pstep = config.previewStep
        let map = depth.depthDataType == kCVPixelFormatType_DepthFloat32
          ? depth.depthDataMap : depth.converting(toDepthDataType: kCVPixelFormatType_DepthFloat32).depthDataMap
        work.async {
          let r = Self.renderDepth(map, near: lo, far: hi, step: pstep)
          DispatchQueue.main.async {
            self.depthView.image = r.image
            self.depthLargeView.image = r.image
            self.lastDepthImageOk = r.image != nil
            self.lastDepthValid = r.valid
            self.lastCenterCm = r.centerCm
            self.lastDepthSize = r.size
            self.depthBusy = false
          }
        }
      }
    }
    if frame.timestamp - lastDebug > 1 {
      let dt = lastDebug == 0 ? 1 : frame.timestamp - lastDebug
      lastDebug = frame.timestamp
      onStatus(["status": "debug", "fps": Int(Double(frameCount) / dt), "depthFps": Int(Double(depthCount) / dt),
                "tracking": lastTrackingState, "face": lastFaceTracked,
                "light": Int(frame.lightEstimate?.ambientIntensity ?? -1),
                "depthValid": Int(lastDepthValid * 100), "centerCm": lastCenterCm,
                "depthImage": lastDepthImageOk, "depthSize": lastDepthSize,
                "view": "\(Int(bounds.width))x\(Int(bounds.height))",
                "scene": "\(Int(sceneView.bounds.width))x\(Int(sceneView.bounds.height))"])
      frameCount = 0
      depthCount = 0
    }
    guard frame.timestamp - lastPoseEmit > 0.066 else { return }
    lastPoseEmit = frame.timestamp
    guard let f = face, f.isTracked else {
      onPose(["tracked": false])
      return
    }
    let p = Self.pose(face: f.transform, camera: frame.camera.transform)
    onPose(["tracked": true, "yaw": p.yaw, "pitch": p.pitch, "distance": p.distance,
            "depthAge": latestDepthFrame.map { frame.timestamp - $0.timestamp } ?? -1])
  }

  func sessionWasInterrupted(_ session: ARSession) {
    onStatus(["status": "error", "message": "AR Sitzung unterbrochen"])
  }

  func sessionInterruptionEnded(_ session: ARSession) {
    onStatus(["status": "running"])
    start()
  }

  /// Tiefenbild als Falschfarben: nah = warm, fern = kalt, ungültig = transparent.
  nonisolated private static func renderDepth(_ map: CVPixelBuffer, near: Float, far: Float, step: Int) -> (image: UIImage?, valid: Double, centerCm: Int, size: String) {
    CVPixelBufferLockBaseAddress(map, .readOnly)
    defer { CVPixelBufferUnlockBaseAddress(map, .readOnly) }
    let w = CVPixelBufferGetWidth(map), h = CVPixelBufferGetHeight(map), row = CVPixelBufferGetBytesPerRow(map)
    let size = "\(w)x\(h)"
    guard let base = CVPixelBufferGetBaseAddress(map) else { return (nil, 0, -1, size) }
    var validCount = 0
    let cline = (base + (h / 2) * row).assumingMemoryBound(to: Float32.self)
    let cd = cline[w / 2]
    let centerCm = cd.isFinite && cd > 0 ? Int(cd * 100) : -1
    let ow = w / step, oh = h / step
    var px = [UInt8](repeating: 0, count: ow * oh * 4)
    for y in 0..<oh {
      let line = (base + y * step * row).assumingMemoryBound(to: Float32.self)
      for x in 0..<ow {
        let d = line[x * step]
        guard d.isFinite, d > 0.05, d < 3 else { continue }
        validCount += 1
        guard d >= near - 0.02, d <= far + 0.02 else { continue } // außerhalb des Bereichs ausblenden
        let t = max(0, min(1, (d - near) / max(0.01, far - near)))
        let o = (y * ow + x) * 4
        px[o] = UInt8(255 * (1 - t))
        px[o + 1] = UInt8(255 * (1 - abs(t - 0.5) * 2) * 0.9)
        px[o + 2] = UInt8(255 * t)
        px[o + 3] = 255
      }
    }
    let valid = Double(validCount) / Double(max(1, ow * oh))
    let provider = CGDataProvider(data: Data(px) as CFData)
    guard let p = provider,
          let cg = CGImage(width: ow, height: oh, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: ow * 4,
                           space: CGColorSpaceCreateDeviceRGB(),
                           bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.premultipliedLast.rawValue),
                           provider: p, decode: nil, shouldInterpolate: false, intent: .defaultIntent) else {
      return (nil, valid, centerCm, size)
    }
    // Sensorbild liegt quer, für das Hochformat drehen und wie ein Spiegel anzeigen
    return (UIImage(cgImage: cg, scale: 1, orientation: .leftMirrored), valid, centerCm, size)
  }

  func session(_ session: ARSession, didFailWithError error: Error) {
    onStatus(["status": "error", "message": error.localizedDescription])
  }

  /// Gieren/Nicken des Kopfes relativ zur Blickrichtung zur Kamera, in Grad.
  /// Unabhängig davon, wie das Handy gehalten wird (Welt ist schwerkraftausgerichtet).
  static func pose(face: simd_float4x4, camera: simd_float4x4) -> (yaw: Double, pitch: Double, distance: Double) {
    let fp = SIMD3<Float>(face.columns.3.x, face.columns.3.y, face.columns.3.z)
    let cp = SIMD3<Float>(camera.columns.3.x, camera.columns.3.y, camera.columns.3.z)
    let f = simd_normalize(SIMD3<Float>(face.columns.2.x, face.columns.2.y, face.columns.2.z))
    let c = simd_normalize(cp - fp)
    var yaw = atan2(f.x, f.z) - atan2(c.x, c.z)
    if yaw > .pi { yaw -= 2 * .pi }
    if yaw < -.pi { yaw += 2 * .pi }
    let pitch = asin(max(-1, min(1, f.y))) - asin(max(-1, min(1, c.y)))
    return (Double(yaw) * 180 / .pi, Double(pitch) * 180 / .pi, Double(simd_length(cp - fp)))
  }

  // MARK: Aufnahme

  func capture(pose: String, promise: Promise) {
    guard let frame = latestDepthFrame,
          let face = frame.anchors.compactMap({ $0 as? ARFaceAnchor }).first else {
      promise.reject("E_NO_DEPTH", "Noch kein Tiefenbild mit erkanntem Gesicht")
      return
    }
    if let now = sceneView.session.currentFrame?.timestamp, now - frame.timestamp > config.staleS {
      promise.reject("E_STALE", "Tiefenbild zu alt, kurz still halten")
      return
    }
    latestDepthFrame = nil // dieselbe Aufnahme nicht doppelt verwenden
    if faceIndices.isEmpty { faceIndices = face.geometry.triangleIndices }
    let angles = Self.pose(face: face.transform, camera: frame.camera.transform)
    let wantLandmarks = pose == "frontal" && landmarks3D == nil && !landmarksPending
    if wantLandmarks { landmarksPending = true }
    let ctx = ciContext
    let cfg = config
    work.async {
      let result = self.process(frame: frame, face: face, pose: pose, yaw: angles.yaw, pitch: angles.pitch, cfg: cfg)
      let lms = wantLandmarks ? Self.computeLandmarks(frame: frame, face: face, context: ctx) : nil
      DispatchQueue.main.async {
        guard let cap = result else {
          promise.reject("E_PROCESS", "Tiefenbild konnte nicht gelesen werden")
          return
        }
        self.captures.append(cap)
        if wantLandmarks {
          self.landmarksPending = false
          if let l = lms, l.compactMap({ $0 }).count >= 20 { self.landmarks3D = l }
        }
        promise.resolve(["points": cap.points.count, "captures": self.captures.count,
                         "landmarks": self.landmarks3D?.compactMap({ $0 }).count ?? 0])
      }
    }
  }

  nonisolated private func process(frame: ARFrame, face: ARFaceAnchor, pose: String, yaw: Double, pitch: Double, cfg: ScanConfig) -> ScanCapture? {
    guard let raw = frame.capturedDepthData else { return nil }
    let depth = raw.depthDataType == kCVPixelFormatType_DepthFloat32
      ? raw : raw.converting(toDepthDataType: kCVPixelFormatType_DepthFloat32)
    let dm = depth.depthDataMap
    let img = frame.capturedImage
    CVPixelBufferLockBaseAddress(dm, .readOnly)
    CVPixelBufferLockBaseAddress(img, .readOnly)
    defer {
      CVPixelBufferUnlockBaseAddress(dm, .readOnly)
      CVPixelBufferUnlockBaseAddress(img, .readOnly)
    }
    guard let dBase = CVPixelBufferGetBaseAddress(dm),
          CVPixelBufferGetPlaneCount(img) >= 2,
          let yPlane = CVPixelBufferGetBaseAddressOfPlane(img, 0),
          let uvPlane = CVPixelBufferGetBaseAddressOfPlane(img, 1) else { return nil }

    let dw = CVPixelBufferGetWidth(dm), dh = CVPixelBufferGetHeight(dm)
    let dRow = CVPixelBufferGetBytesPerRow(dm)
    let iw = CVPixelBufferGetWidthOfPlane(img, 0), ih = CVPixelBufferGetHeightOfPlane(img, 0)
    let yStride = CVPixelBufferGetBytesPerRowOfPlane(img, 0)
    let uvStride = CVPixelBufferGetBytesPerRowOfPlane(img, 1)
    let yPtr = yPlane.assumingMemoryBound(to: UInt8.self)
    let uvPtr = uvPlane.assumingMemoryBound(to: UInt8.self)

    // Kamera-Intrinsik gilt für capturedImage, auf die Tiefenauflösung skalieren
    let K = frame.camera.intrinsics
    let res = frame.camera.imageResolution
    let sx = Float(dw) / Float(res.width), sy = Float(dh) / Float(res.height)
    let fx = K[0][0] * sx, fy = K[1][1] * sy, cx = K[2][0] * sx, cy = K[2][1] * sy
    let imgScaleX = Float(iw) / Float(dw), imgScaleY = Float(ih) / Float(dh)

    // Kamera -> Welt -> Kopf
    let camToHead = face.transform.inverse * frame.camera.transform

    var pts: [SIMD3<Float>] = []
    var cols: [SIMD3<UInt8>] = []
    pts.reserveCapacity(dw * dh / 3)
    cols.reserveCapacity(dw * dh / 3)

    for v in 0..<dh {
      let row = (dBase + v * dRow).assumingMemoryBound(to: Float32.self)
      for u in 0..<dw {
        let d = row[u]
        guard d.isFinite, d > cfg.scanMinM, d < cfg.scanMaxM else { continue }
        // Bildkoordinaten (x rechts, y unten, z vorne) -> ARKit Kamera (x rechts, y oben, z hinten)
        let xc = (Float(u) + 0.5 - cx) * d / fx
        let yc = (Float(v) + 0.5 - cy) * d / fy
        let ph = camToHead * SIMD4<Float>(xc, -yc, -d, 1)
        let p = SIMD3<Float>(ph.x, ph.y, ph.z)
        guard simd_length(p) < cfg.headRadiusM, p.y > cfg.neckMinYM else { continue }

        let ix = min(iw - 1, Int((Float(u) + 0.5) * imgScaleX))
        let iy = min(ih - 1, Int((Float(v) + 0.5) * imgScaleY))
        let Y = Float(yPtr[iy * yStride + ix])
        let uvi = (iy / 2) * uvStride + (ix / 2) * 2
        let cb = Float(uvPtr[uvi]) - 128, cr = Float(uvPtr[uvi + 1]) - 128
        let r = Y + 1.402 * cr, g = Y - 0.344136 * cb - 0.714136 * cr, b = Y + 1.772 * cb
        pts.append(p)
        cols.append(SIMD3<UInt8>(Self.clamp8(r), Self.clamp8(g), Self.clamp8(b)))
      }
    }
    return ScanCapture(pose: pose, yaw: yaw, pitch: pitch, faceTransform: face.transform,
                       cameraTransform: frame.camera.transform, points: pts, colors: cols,
                       faceVertices: face.geometry.vertices)
  }

  nonisolated private static func clamp8(_ v: Float) -> UInt8 { UInt8(max(0, min(255, v.rounded()))) }

  func reset() {
    captures.removeAll()
    landmarks3D = nil
    landmarksPending = false
  }

  /// Vision Gesichtspunkte im Kamerabild finden und über das Tiefenbild ins Kopfsystem heben.
  nonisolated private static func computeLandmarks(frame: ARFrame, face: ARFaceAnchor, context: CIContext) -> [SIMD3<Float>?]? {
    guard let raw = frame.capturedDepthData,
          let pts2D = FaceLandmarkDetector.detectInCameraBuffer(frame.capturedImage, context: context) else { return nil }
    let depth = raw.depthDataType == kCVPixelFormatType_DepthFloat32
      ? raw : raw.converting(toDepthDataType: kCVPixelFormatType_DepthFloat32)
    let dm = depth.depthDataMap
    CVPixelBufferLockBaseAddress(dm, .readOnly)
    defer { CVPixelBufferUnlockBaseAddress(dm, .readOnly) }
    guard let base = CVPixelBufferGetBaseAddress(dm) else { return nil }
    let dw = CVPixelBufferGetWidth(dm), dh = CVPixelBufferGetHeight(dm), row = CVPixelBufferGetBytesPerRow(dm)
    let res = frame.camera.imageResolution
    let sx = Float(dw) / Float(res.width), sy = Float(dh) / Float(res.height)
    let K = frame.camera.intrinsics
    let fx = K[0][0] * sx, fy = K[1][1] * sy, cx = K[2][0] * sx, cy = K[2][1] * sy
    let camToHead = face.transform.inverse * frame.camera.transform
    return pts2D.map { p -> SIMD3<Float>? in
      let u = Float(p.x) * sx, v = Float(p.y) * sy
      // Median der gültigen Tiefen in 5x5 Umgebung
      var ds: [Float] = []
      for dy in -2...2 {
        for dx in -2...2 {
          let x = Int(u) + dx, y = Int(v) + dy
          guard x >= 0, y >= 0, x < dw, y < dh else { continue }
          let d = (base + y * row).assumingMemoryBound(to: Float32.self)[x]
          if d.isFinite, d > 0.1, d < 1.2 { ds.append(d) }
        }
      }
      guard ds.count >= 5 else { return nil }
      ds.sort()
      let d = ds[ds.count / 2]
      let xc = (u - cx) * d / fx, yc = (v - cy) * d / fy
      let ph = camToHead * SIMD4<Float>(xc, -yc, -d, 1)
      return SIMD3<Float>(ph.x, ph.y, ph.z)
    }
  }

  // MARK: Anzeige Modus

  func setMode(_ newMode: String) {
    mode = newMode
    applyMode()
  }

  private func applyMode() {
    layoutDepthView()
    guard let root = faceRoot, let geoNode = faceGeoNode, let mat = geoNode.geometry?.firstMaterial else { return }
    overlayNode?.removeFromParentNode()
    overlayNode = nil
    for n in overlayNodes { n.isHidden = mode != "overlay" }
    if mode == "overlay" {
      // Gesichtsnetz unsichtbar, verdeckt aber Punkte auf der abgewandten Seite
      mat.fillMode = .fill
      mat.colorBufferWriteMask = []
      geoNode.renderingOrder = -1
    } else if mode == "beard" {
      // Gesichtsnetz unsichtbar, verdeckt aber Punkte auf der abgewandten Kopfseite
      mat.fillMode = .fill
      mat.colorBufferWriteMask = []
      geoNode.renderingOrder = -1
      let pointsNode = SCNNode()
      overlayNode = pointsNode
      root.addChildNode(pointsNode)
      work.async {
        let geo = Self.buildOverlayGeometry()
        DispatchQueue.main.async {
          guard self.overlayNode === pointsNode else { return }
          pointsNode.geometry = geo
          self.onStatus(["status": "running", "overlayPoints": geo?.sources.first?.vectorCount ?? 0])
        }
      }
    } else {
      mat.fillMode = .lines
      mat.colorBufferWriteMask = .all
      geoNode.renderingOrder = 0
    }
  }

  /// Punkte aus dem Profil: rot = muss weg, gelb = Grenzlinie. Bleibender Bart wird nicht gezeichnet.
  nonisolated private static func buildOverlayGeometry() -> SCNGeometry? {
    let profile = BeardProfile.shared
    profile.loadIfNeeded()
    let cls = profile.targetClasses()
    let pts = profile.points
    var verts: [SCNVector3] = []
    var cols: [SIMD4<Float>] = []
    for i in 0..<min(pts.count, cls.count) where cls[i] == 2 || cls[i] == 3 {
      let p = pts[i]
      verts.append(SCNVector3(p.x, p.y, p.z))
      cols.append(cls[i] == 3 ? SIMD4<Float>(1, 0.85, 0.1, 1) : SIMD4<Float>(1, 0.15, 0.15, 0.55))
    }
    guard !verts.isEmpty else { return nil }
    let vSrc = SCNGeometrySource(vertices: verts)
    let cData = cols.withUnsafeBufferPointer { Data(buffer: $0) }
    let cSrc = SCNGeometrySource(data: cData, semantic: .color, vectorCount: cols.count, usesFloatComponents: true,
                                 componentsPerVector: 4, bytesPerComponent: MemoryLayout<Float>.size,
                                 dataOffset: 0, dataStride: MemoryLayout<SIMD4<Float>>.stride)
    let idx = (0..<Int32(verts.count)).map { $0 }
    let element = SCNGeometryElement(indices: idx, primitiveType: .point)
    element.pointSize = 4
    element.minimumPointScreenSpaceRadius = 1.5
    element.maximumPointScreenSpaceRadius = 5
    let geo = SCNGeometry(sources: [vSrc, cSrc], elements: [element])
    let m = SCNMaterial()
    m.lightingModel = .constant
    m.diffuse.contents = UIColor.white
    m.writesToDepthBuffer = false
    m.blendMode = .alpha
    geo.materials = [m]
    return geo
  }

  // MARK: Export

  /// Schreibt kopf_punkte.ply, gesicht_mesh.obj und scan.json (alles in Millimetern).
  func finish(promise: Promise) {
    let caps = captures, indices = faceIndices, landmarks = landmarks3D, cfg = config
    let device = UIDevice.current.model + " iOS " + UIDevice.current.systemVersion
    guard !caps.isEmpty else {
      promise.reject("E_EMPTY", "Keine Aufnahmen vorhanden")
      return
    }
    work.async {
      do {
        let fmt = DateFormatter()
        fmt.dateFormat = "yyyy-MM-dd_HH-mm-ss"
        let docs = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
        let dir = docs.appendingPathComponent("scans/bart-scan_\(fmt.string(from: Date()))", isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)

        let ply = dir.appendingPathComponent("kopf_punkte.ply")
        let merged = self.mergeVoxels(caps, cfg: cfg)
        let n = try self.writeMergedPLY(merged, to: ply)
        let lms = landmarks ?? []
        try BeardProfile.shared.saveScan(points: merged.map { $0.p }, colors: merged.map { $0.c }, landmarks: lms)

        let obj = dir.appendingPathComponent("gesicht_mesh.obj")
        let ref = caps.first(where: { $0.pose == "frontal" }) ?? caps[0]
        try self.writeOBJ(vertices: ref.faceVertices, indices: indices, to: obj)

        let json = dir.appendingPathComponent("scan.json")
        try self.writeJSON(caps, mergedPoints: n, indices: indices, device: device, cfg: cfg, to: json)

        DispatchQueue.main.async {
          promise.resolve(["directory": dir.path, "points": n,
                           "files": [ply.path, obj.path, json.path]])
        }
      } catch {
        DispatchQueue.main.async { promise.reject("E_WRITE", error.localizedDescription) }
      }
    }
  }

  private struct Voxel { var p = SIMD3<Float>(repeating: 0); var c = SIMD3<Float>(repeating: 0); var n: Float = 0 }
  struct MergedPoint { let p: SIMD3<Float>; let c: SIMD3<UInt8>; let hits: UInt8 }

  /// Alle Aufnahmen in ein Voxelgitter mitteln (glättet das Rauschen der TrueDepth Kamera). Meter.
  nonisolated private func mergeVoxels(_ caps: [ScanCapture], cfg: ScanConfig) -> [MergedPoint] {
    var grid: [SIMD3<Int32>: Voxel] = [:]
    let vs = cfg.voxelM
    for cap in caps {
      for (i, p) in cap.points.enumerated() {
        let k = SIMD3<Int32>(Int32((p.x / vs).rounded(.down)), Int32((p.y / vs).rounded(.down)),
                             Int32((p.z / vs).rounded(.down)))
        var vx = grid[k] ?? Voxel()
        vx.p += p
        let c = cap.colors[i]
        vx.c += SIMD3<Float>(Float(c.x), Float(c.y), Float(c.z))
        vx.n += 1
        grid[k] = vx
      }
    }
    // Einzelne Ausreißer-Voxel (nur 1 Messung) verwerfen, wenn genug Aufnahmen da sind
    let minHits: Float = caps.count >= cfg.minHitsCaptures ? cfg.minHits : 1
    return grid.values.filter { $0.n >= minHits }.map { vx in
      let c = vx.c / vx.n
      return MergedPoint(p: vx.p / vx.n, c: SIMD3<UInt8>(Self.clamp8(c.x), Self.clamp8(c.y), Self.clamp8(c.z)),
                         hits: UInt8(min(255, vx.n)))
    }
  }

  nonisolated private func writeMergedPLY(_ kept: [MergedPoint], to url: URL) throws -> Int {
    var data = Data()
    let header = """
    ply
    format binary_little_endian 1.0
    comment Bart Schablone Kopfscan, Einheit Millimeter, Koordinaten relativ zum ARKit Kopfanker
    element vertex \(kept.count)
    property float x
    property float y
    property float z
    property uchar red
    property uchar green
    property uchar blue
    property uchar hits
    end_header

    """
    data.append(header.data(using: .ascii)!)
    data.reserveCapacity(header.count + kept.count * 16)
    for m in kept {
      let p = m.p * 1000
      for f in [p.x, p.y, p.z] { withUnsafeBytes(of: f.bitPattern.littleEndian) { data.append(contentsOf: $0) } }
      data.append(contentsOf: [m.c.x, m.c.y, m.c.z, m.hits])
    }
    try data.write(to: url)
    return kept.count
  }

  nonisolated private func writeOBJ(vertices: [SIMD3<Float>], indices: [Int16], to url: URL) throws {
    var s = "# ARKit Gesichtsnetz, Millimeter, Kopfanker-Koordinaten\n"
    s.reserveCapacity(vertices.count * 40 + indices.count * 8)
    for v in vertices { s += String(format: "v %.3f %.3f %.3f\n", v.x * 1000, v.y * 1000, v.z * 1000) }
    var i = 0
    while i + 2 < indices.count {
      s += "f \(Int(indices[i]) + 1) \(Int(indices[i + 1]) + 1) \(Int(indices[i + 2]) + 1)\n"
      i += 3
    }
    try s.write(to: url, atomically: true, encoding: .utf8)
  }

  nonisolated private func writeJSON(_ caps: [ScanCapture], mergedPoints: Int, indices: [Int16], device: String, cfg: ScanConfig, to url: URL) throws {
    func mat(_ m: simd_float4x4) -> [Double] {
      [m.columns.0, m.columns.1, m.columns.2, m.columns.3].flatMap { [Double($0.x), Double($0.y), Double($0.z), Double($0.w)] }
    }
    let obj: [String: Any] = [
      "format": "bart-scan-truedepth-v1",
      "created": ISO8601DateFormatter().string(from: Date()),
      "device": device,
      "units": "Millimeter (Punkte, Netz). Matrizen spaltenweise in Metern (ARKit Welt).",
      "merged_points": mergedPoints,
      "voxel_mm": Double(cfg.voxelM * 1000),
      "config": cfg.dictionary,
      "face_triangle_indices": indices.map { Int($0) },
      "captures": caps.map { c in [
        "pose": c.pose, "yaw": c.yaw, "pitch": c.pitch, "points": c.points.count,
        "face_transform": mat(c.faceTransform), "camera_transform": mat(c.cameraTransform),
        "face_vertices_mm": c.faceVertices.flatMap { [Double(($0.x * 10000).rounded() / 10),
                                                       Double(($0.y * 10000).rounded() / 10),
                                                       Double(($0.z * 10000).rounded() / 10)] }
      ] as [String: Any] }
    ]
    let data = try JSONSerialization.data(withJSONObject: obj, options: [])
    try data.write(to: url)
  }

  /// Teilen-Menü mit allen Dateien öffnen.
  func share(paths: [String]) {
    let urls = paths.map { URL(fileURLWithPath: $0) }
    var top = window?.rootViewController
    while let presented = top?.presentedViewController { top = presented }
    guard let host = top else { return }
    let vc = UIActivityViewController(activityItems: urls, applicationActivities: nil)
    vc.popoverPresentationController?.sourceView = self
    vc.popoverPresentationController?.sourceRect = CGRect(x: bounds.midX, y: bounds.maxY - 40, width: 1, height: 1)
    host.present(vc, animated: true)
  }
}


/// SceneKit ruft diese Methoden auf seinem Render Thread auf. Deshalb hängen sie nicht an der
/// Ansicht (die an den Haupt Thread gebunden ist), sonst beendet iOS die App beim ersten Bild.
final class FaceSceneDelegate: NSObject, ARSCNViewDelegate, @unchecked Sendable {
  private let device: MTLDevice?
  private let overlay: FaceOverlayStore
  weak var owner: FaceDepthScanView?

  init(device: MTLDevice?, overlay: FaceOverlayStore) {
    self.device = device
    self.overlay = overlay
    super.init()
  }

  nonisolated func renderer(_ renderer: SCNSceneRenderer, nodeFor anchor: ARAnchor) -> SCNNode? {
    guard anchor is ARFaceAnchor, let device = device ?? renderer.device,
          let geo = ARSCNFaceGeometry(device: device) else { return nil }
    geo.firstMaterial?.fillMode = .lines
    geo.firstMaterial?.lightingModel = .constant
    geo.firstMaterial?.diffuse.contents = UIColor(red: 0.30, green: 0.64, blue: 1.0, alpha: 0.55)
    let root = SCNNode()
    let geoNode = SCNNode(geometry: geo)
    root.addChildNode(geoNode)
    DispatchQueue.main.async { [weak self] in
      self?.owner?.attachFaceNodes(root: root, geoNode: geoNode)
    }
    return root
  }

  nonisolated func renderer(_ renderer: SCNSceneRenderer, didUpdate node: SCNNode, for anchor: ARAnchor) {
    guard let face = anchor as? ARFaceAnchor,
          let geo = node.childNodes.first?.geometry as? ARSCNFaceGeometry else { return }
    geo.update(from: face.geometry)
    if !overlay.isEmpty { overlay.update(with: face.geometry) }
  }
}


/// Scan Parameter. Vorgaben hier, überschreibbar per Prop "scanConfig" (Zahlenwerte aus JavaScript).
struct ScanConfig: Sendable {
  var headRadiusM: Float = 0.24       // Punkte weiter als das vom Kopfmittelpunkt werden verworfen
  var neckMinYM: Float = -0.24        // tiefste Höhe (Hals) relativ zum Kopfmittelpunkt
  var scanMinM: Float = 0.1           // gültige Tiefe beim Pose Scan
  var scanMaxM: Float = 1.2
  var voxelM: Float = 0.0015          // Rastergröße beim Mitteln der Punktwolke
  var minHits: Float = 2              // so oft muss ein Voxel getroffen sein ...
  var minHitsCaptures: Int = 6        // ... wenn mindestens so viele Aufnahmen da sind
  var staleS: Double = 0.3            // maximales Alter des Tiefenbilds bei einer Aufnahme
  var recIntervalS: Double = 0.2      // Abstand der Bilder bei der Tiefenaufnahme
  var recStep: Int = 2                // Verkleinerung der Tiefenaufnahme (2 = 320x240)
  var recMinM: Float = 0.05
  var recMaxM: Float = 3
  var previewIntervalS: Double = 0.15 // Aktualisierung der Tiefenvorschau
  var previewStep: Int = 2
  var recColorW: Int = 960            // Breite des Farbbilds bei der Aufnahme, 0 = ohne Farbe
  var recJpegQ: Double = 0.85

  init() {}

  init(_ d: [String: Double]) {
    func f(_ k: String, _ v: Float) -> Float { d[k].map { Float($0) } ?? v }
    func dd(_ k: String, _ v: Double) -> Double { d[k] ?? v }
    func i(_ k: String, _ v: Int) -> Int { d[k].map { max(1, Int($0)) } ?? v }
    headRadiusM = f("headRadiusM", headRadiusM)
    neckMinYM = f("neckMinYM", neckMinYM)
    scanMinM = f("scanMinM", scanMinM)
    scanMaxM = f("scanMaxM", scanMaxM)
    voxelM = max(0.0005, f("voxelM", voxelM))
    minHits = f("minHits", minHits)
    minHitsCaptures = i("minHitsCaptures", minHitsCaptures)
    staleS = dd("staleS", staleS)
    recIntervalS = max(0.05, dd("recIntervalS", recIntervalS))
    recStep = i("recStep", recStep)
    recMinM = f("recMinM", recMinM)
    recMaxM = f("recMaxM", recMaxM)
    previewIntervalS = max(0.05, dd("previewIntervalS", previewIntervalS))
    previewStep = i("previewStep", previewStep)
    recColorW = d["recColorW"].map { max(0, Int($0)) } ?? recColorW
    recJpegQ = max(0.3, min(1, dd("recJpegQ", recJpegQ)))
  }

  var dictionary: [String: Double] {
    ["headRadiusM": Double(headRadiusM), "neckMinYM": Double(neckMinYM), "scanMinM": Double(scanMinM),
     "scanMaxM": Double(scanMaxM), "voxelM": Double(voxelM), "minHits": Double(minHits),
     "minHitsCaptures": Double(minHitsCaptures), "staleS": staleS, "recIntervalS": recIntervalS,
     "recStep": Double(recStep), "recMinM": Double(recMinM), "recMaxM": Double(recMaxM),
     "previewIntervalS": previewIntervalS, "previewStep": Double(previewStep),
     "recColorW": Double(recColorW), "recJpegQ": recJpegQ]
  }
}

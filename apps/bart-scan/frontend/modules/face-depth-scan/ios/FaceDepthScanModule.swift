import ExpoModulesCore
import ARKit

public class FaceDepthScanModule: Module {
  private let photoQueue = DispatchQueue(label: "de.baumgartner.facedepthscan.photos", qos: .userInitiated)

  public func definition() -> ModuleDefinition {
    Name("FaceDepthScan")

    Function("isSupported") { () -> Bool in
      ARFaceTrackingConfiguration.isSupported
    }

    /// Stand des gespeicherten Gesichtsprofils (Scan, Gesichtspunkte, ausgewertete Fotos).
    AsyncFunction("getProfileInfo") { (promise: Promise) in
      self.photoQueue.async { promise.resolve(BeardProfile.shared.info()) }
    }

    /// Foto des gewünschten Barts lokal auswerten und zum Profil addieren.
    AsyncFunction("analyzePhoto") { (uri: String, promise: Promise) in
      self.photoQueue.async {
        do {
          promise.resolve(try BeardProfile.shared.analyzePhoto(path: uri))
        } catch {
          promise.reject(error.localizedDescription, "Foto konnte nicht ausgewertet werden")
        }
      }
    }

    /// Zusammengeführte Punktwolke des letzten Kopfscans (Kopfanker, Meter, mit Farbe) als Rohdaten für JS.
    AsyncFunction("getSavedCloud") { (maxPoints: Int, promise: Promise) in
      self.photoQueue.async {
        let p = BeardProfile.shared
        p.loadIfNeeded()
        promise.resolve(FaceDepthScanView.cloudPayload(points: p.points, colors: p.colors, maxPoints: maxPoints))
      }
    }

    AsyncFunction("resetBeard") { (promise: Promise) in
      self.photoQueue.async {
        do {
          try BeardProfile.shared.resetBeard()
          promise.resolve(nil)
        } catch {
          promise.reject("E_RESET", error.localizedDescription)
        }
      }
    }

    View(FaceDepthScanView.self) {
      Events("onPose", "onStatus", "onProbe")

      Prop("mode") { (view: FaceDepthScanView, mode: String?) in
        view.setMode(mode ?? "scan")
      }

      Prop("depthPreview") { (view: FaceDepthScanView, value: String?) in
        view.setDepthPreview(value ?? "small")
      }

      Prop("scanConfig") { (view: FaceDepthScanView, value: [String: Double]?) in
        view.setConfig(value ?? [:])
      }

      Prop("depthRangeCm") { (view: FaceDepthScanView, value: [Double]?) in
        view.setDepthRange(value ?? [20, 80])
      }

      /// Punktschichten auf dem Gesicht (Format siehe FaceOverlay.swift), nur im Modus "overlay" sichtbar.
      Prop("faceLayers") { (view: FaceDepthScanView, value: [[String: Any]]?) in
        view.setFaceLayers(value ?? [])
      }

      /// Farbmessung an Gesichtspunkten: { pts: [...], intervalS: 0.2 }, Ergebnis kommt als onProbe.
      Prop("probe") { (view: FaceDepthScanView, value: [String: Any]?) in
        view.setProbe(value ?? [:])
      }

      AsyncFunction("setLayerColors") { (view: FaceDepthScanView, id: String, colors: [Double]) in
        view.setLayerColors(id: id, colors: colors)
      }

      AsyncFunction("captureCloud") { (view: FaceDepthScanView, options: [String: Double], promise: Promise) in
        view.captureCloud(options: options, promise: promise)
      }

      AsyncFunction("snapshot") { (view: FaceDepthScanView, promise: Promise) in
        view.snapshot(promise: promise)
      }

      AsyncFunction("getFaceMesh") { (view: FaceDepthScanView, promise: Promise) in
        view.faceMesh(promise: promise)
      }

      AsyncFunction("startRecording") { (view: FaceDepthScanView, seconds: Double, promise: Promise) in
        view.startRecording(seconds: seconds, promise: promise)
      }

      AsyncFunction("stopRecording") { (view: FaceDepthScanView) in
        view.stopRecording()
      }

      AsyncFunction("capture") { (view: FaceDepthScanView, pose: String, promise: Promise) in
        view.capture(pose: pose, promise: promise)
      }

      AsyncFunction("reset") { (view: FaceDepthScanView) in
        view.reset()
      }

      AsyncFunction("finish") { (view: FaceDepthScanView, promise: Promise) in
        view.finish(promise: promise)
      }

      AsyncFunction("share") { (view: FaceDepthScanView, paths: [String]) in
        view.share(paths: paths)
      }
    }
  }
}

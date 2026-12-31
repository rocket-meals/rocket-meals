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
      Events("onPose", "onStatus")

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

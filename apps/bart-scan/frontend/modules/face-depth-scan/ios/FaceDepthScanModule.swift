import ExpoModulesCore
import ARKit

public class FaceDepthScanModule: Module {
  public func definition() -> ModuleDefinition {
    Name("FaceDepthScan")

    Function("isSupported") { () -> Bool in
      ARFaceTrackingConfiguration.isSupported
    }

    View(FaceDepthScanView.self) {
      Events("onPose", "onStatus")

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

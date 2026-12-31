import SwiftUI
import Capacitor
import UIKit

public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> CAPBridgeViewController {
        AxonBridgeViewController()
    }

    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}

// Registers AxonView's native helpers with the Capacitor bridge.
class AxonBridgeViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(VeloxDevicePlugin())
    }
}

// Native helpers for the phone viewer: keep the screen awake during a session
// and save files received from the PC into Files › On My iPhone › AxonView.
@objc(VeloxDevicePlugin)
public class VeloxDevicePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "VeloxDevicePlugin"
    public let jsName = "VeloxDevice"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "setKeepAwake", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "haptic", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "checkStorage", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "downloadBegin", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "downloadAppend", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "downloadFinish", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name = "downloadAbort", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name = "downloadClearPartials", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name = "openDownload", returnType: CAPPluginReturnPromise),
    ]

    private let queue = DispatchQueue(label: "app.axonview.files")
    private var incoming: [String: URL] = [:] // Accessed only on `queue`.

    @objc func setKeepAwake(_ call: CAPPluginCall) {
        let enabled = call.getBool("enabled") ?? false
        DispatchQueue.main.async {
            UIApplication.shared.isIdleTimerDisabled = enabled
            call.resolve()
        }
    }

    // Short haptic pulse confirming a phone tap or click on the remote PC.
    @objc func haptic(_ call: CAPPluginCall) {
        let style = call.getString("style") ?? "light"
        DispatchQueue.main.async {
            let feedback: UIImpactFeedbackGenerator.FeedbackStyle =
                style == "heavy" ? .heavy : style == "medium" ? .medium : .light
            let generator = UIImpactFeedbackGenerator(style: feedback)
            generator.prepare()
            generator.impactOccurred()
            call.resolve()
        }
    }

    private func safeName(_ raw: String?) -> String {
        var name = (raw ?? "").replacingOccurrences(of: "\\", with: "/")
        if let last = name.split(separator: "/").last { name = String(last) }
        let banned = CharacterSet(charactersIn: "<>:\"|?*").union(.controlCharacters)
        name = String(name.unicodeScalars.map { banned.contains($0) ? "_" : Character($0) })
            .trimmingCharacters(in: .whitespaces)
        if name.isEmpty || name == "." || name == ".." { name = "file" }
        return String(name.prefix(180))
    }

    private func uniqueURL(in dir: URL, name: String) -> URL {
        var url = dir.appendingPathComponent(name)
        let stem = (name as NSString).deletingPathExtension
        let ext = (name as NSString).pathExtension
        var index = 1
        while FileManager.default.fileExists(atPath: url.path) && index < 1000 {
            url = dir.appendingPathComponent(ext.isEmpty ? "\(stem) (\(index))" : "\(stem) (\(index)).\(ext)")
            index += 1
        }
        return url
    }

    private static let storageHeadroomBytes: Int64 = 64 * 1024 * 1024

    private func availableStorageBytes() -> Int64? {
        let docs = try? FileManager.default.url(for: .documentDirectory, in: .userDomainMask,
                                                appropriateFor: nil, create: true)
        if let values = try? docs?.resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey]),
           let capacity = values.volumeAvailableCapacityForImportantUsage {
            return capacity
        }
        if let attrs = try? FileManager.default.attributesOfFileSystem(forPath: NSHomeDirectory()),
           let free = attrs[.systemFreeSize] as? NSNumber {
            return free.int64Value
        }
        return nil
    }

    @objc func checkStorage(_ call: CAPPluginCall) {
        let size = Int64(max(0, call.getDouble("size") ?? 0))
        queue.async {
            guard let available = self.availableStorageBytes() else {
                call.resolve(["ok": true])
                return
            }
            let ok = available >= size + Self.storageHeadroomBytes
            var payload: [String: Any] = ["ok": ok, "availableBytes": available]
            if !ok { payload["reason"] = "Not enough free storage on this phone." }
            call.resolve(payload)
        }
    }

    private func validResumeKey(_ raw: String) -> Bool {
        return raw.range(of: "^[A-Za-z0-9_-]{8,80}$", options: .regularExpression) != nil
    }

    @objc func downloadBegin(_ call: CAPPluginCall) {
        let size = Int64(max(0, call.getDouble("size") ?? 0))
        let resumeKey = call.getString("resumeKey") ?? ""
        queue.async {
            let token = self.validResumeKey(resumeKey) ? resumeKey : UUID().uuidString
            let dir = FileManager.default.temporaryDirectory.appendingPathComponent("axon-incoming", isDirectory: true)
            try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            let url = dir.appendingPathComponent(token + ".part")
            let attrs = try? FileManager.default.attributesOfItem(atPath: url.path)
            let existing = (attrs?[.size] as? NSNumber)?.int64Value ?? 0
            let offset = existing > 0 && existing < size ? existing : 0
            if let available = self.availableStorageBytes(),
               available < max(0, size - offset) + Self.storageHeadroomBytes {
                call.reject("Not enough free storage on this phone.")
                return
            }
            if offset == 0 && !FileManager.default.createFile(atPath: url.path, contents: nil) {
                call.reject("This phone could not prepare storage for the incoming file.")
                return
            }
            self.incoming[token] = url
            call.resolve(["token": token, "offset": offset])
        }
    }

    @objc func downloadAppend(_ call: CAPPluginCall) {
        let token = call.getString("token") ?? ""
        let data = call.getString("data") ?? ""
        queue.async {
            guard let url = self.incoming[token], let bytes = Data(base64Encoded: data) else {
                call.reject("The incoming file transfer was cancelled.")
                return
            }
            do {
                let handle = try FileHandle(forWritingTo: url)
                defer { try? handle.close() }
                try handle.seekToEnd()
                try handle.write(contentsOf: bytes)
                call.resolve()
            } catch {
                call.reject("Could not write the incoming file. Check free storage.")
            }
        }
    }

    @objc func downloadFinish(_ call: CAPPluginCall) {
        let token = call.getString("token") ?? ""
        let name = safeName(call.getString("name"))
        queue.async {
            guard let part = self.incoming.removeValue(forKey: token) else {
                call.reject("The incoming file transfer was cancelled.")
                return
            }
            do {
                let docs = try FileManager.default.url(for: .documentDirectory, in: .userDomainMask,
                                                       appropriateFor: nil, create: true)
                let dir = docs.appendingPathComponent("Received", isDirectory: true)
                try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
                let target = self.uniqueURL(in: dir, name: name)
                try FileManager.default.moveItem(at: part, to: target)
                call.resolve(["uri": target.absoluteString, "location": "Files › AxonView › Received"])
            } catch {
                try? FileManager.default.removeItem(at: part)
                call.reject("Could not save the file. Check free storage.")
            }
        }
    }

    @objc func downloadAbort(_ call: CAPPluginCall) {
        let token = call.getString("token") ?? ""
        let keepPartial = call.getBool("keepPartial") ?? false
        queue.async {
            if let part = self.incoming.removeValue(forKey: token), !keepPartial {
                try? FileManager.default.removeItem(at: part)
            }
            call.resolve()
        }
    }

    @objc func downloadClearPartials(_ call: CAPPluginCall) {
        queue.async {
            let dir = FileManager.default.temporaryDirectory.appendingPathComponent("axon-incoming", isDirectory: true)
            let items = (try? FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil)) ?? []
            var removed = 0
            for url in items where url.pathExtension == "part" && !self.incoming.values.contains(url) {
                if (try? FileManager.default.removeItem(at: url)) != nil { removed += 1 }
            }
            call.resolve(["count": removed])
        }
    }

    @objc func openDownload(_ call: CAPPluginCall) {
        guard let raw = call.getString("uri"), let url = URL(string: raw), url.isFileURL,
              FileManager.default.fileExists(atPath: url.path) else {
            call.reject("This file cannot be opened.")
            return
        }
        DispatchQueue.main.async {
            guard let presenter = self.bridge?.viewController else {
                call.reject("This file cannot be opened.")
                return
            }
            let sheet = UIActivityViewController(activityItems: [url], applicationActivities: nil)
            sheet.popoverPresentationController?.sourceView = presenter.view
            sheet.popoverPresentationController?.sourceRect = CGRect(x: presenter.view.bounds.midX,
                                                                     y: presenter.view.bounds.midY, width: 0, height: 0)
            presenter.present(sheet, animated: true)
            call.resolve()
        }
    }
}

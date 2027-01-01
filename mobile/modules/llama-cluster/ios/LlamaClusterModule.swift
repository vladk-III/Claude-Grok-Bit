import ExpoModulesCore
import Network
import UIKit

private let workerPort = 50052
private let helloPort: UInt16 = 50053
private let privateSubnet = "192.168.49."

/// iPhone/iPad side of the phone cluster. It only helps: the main phone
/// (Android) runs the model and sends some of its layers here.
public class LlamaClusterModule: Module {
  private let worker = CrewbitWorker.shared
  private lazy var link = MainPhoneLink(port: workerPort, id: workerId(), ram: { [worker] in worker.availableMb }, ready: { [worker] in worker.state == "running" })
  private var bonjour: BonjourAdvert?
  /// The person asked to help; iOS pauses it while the app is in the background.
  private var helping = false

  public func definition() -> ModuleDefinition {
    Name("LlamaCluster")

    OnCreate {
      // Automated tests only (xcrun simctl launch … -CrewbitAutoHelp ip-token).
      if let pair = UserDefaults.standard.string(forKey: "CrewbitAutoHelp"), let dash = pair.lastIndex(of: "-") {
        self.start()
        self.joinWifi(host: String(pair[..<dash]), token: String(pair[pair.index(after: dash)...]))
      }
    }

    OnDestroy {
      self.stopHelping()
      self.link.leave()
    }

    // iOS cuts network connections and GPU work in the background.
    OnAppEntersBackground {
      if self.helping { self.pause() }
    }
    OnAppEntersForeground {
      if self.helping { self.resume() }
    }

    Function("deviceName") { UIDevice.current.model }

    Function("startWorker") { self.start() }
    Function("stopWorker") { self.stopHelping() }
    Function("workerStatus") { self.workerStatus() }

    Function("wifiAddress") { wifiAddress() }

    AsyncFunction("joinPrivateNetwork") { (name: String, passphrase: String, hostIp: String?) -> [String: Any?] in
      // A sideloaded app can't join a Wi-Fi network by itself, so the person
      // picks it in Settings; the password is ready to paste.
      let host = hostIp ?? privateSubnet + "1"
      if wifiAddress()?.hasPrefix(privateSubnet) != true {
        UIPasteboard.general.setItems([["public.utf8-plain-text": passphrase]], options: [
          .localOnly: true, .expirationDate: Date().addingTimeInterval(300),
        ])
      }
      self.worker.allowOnly(host)
      self.link.join(host: host, token: nil, network: name)
      return self.link.status()
    }.runOnQueue(.main)

    AsyncFunction("joinWifi") { (host: String, token: String) -> [String: Any?] in
      self.joinWifi(host: host, token: token)
      return self.link.status()
    }.runOnQueue(.main)

    AsyncFunction("leavePrivateNetwork") {
      self.link.leave()
      self.worker.allowOnly(nil)
    }.runOnQueue(.main)

    Function("privateNetworkStatus") { self.link.status() }

    Function("setKeepScreenOn") { (on: Bool) in
      DispatchQueue.main.async { UIApplication.shared.isIdleTimerDisabled = on }
    }
  }

  private func joinWifi(host: String, token: String) {
    worker.allowOnly(host)
    link.join(host: host, token: token, network: nil)
  }

  private func start() {
    helping = true
    resume()
  }

  private func stopHelping() {
    helping = false
    pause()
  }

  private func resume() {
    let ram = worker.availableMb
    let caches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
    worker.start(onPort: Int32(workerPort), cacheDir: caches.appendingPathComponent("cluster_cache").path)
    DispatchQueue.main.async {
      self.bonjour?.stop()
      self.bonjour = BonjourAdvert(port: workerPort, ram: ram, id: workerId())
    }
  }

  private func pause() {
    worker.stop()
    DispatchQueue.main.async {
      self.bonjour?.stop()
      self.bonjour = nil
    }
  }

  private func workerStatus() -> [String: Any?] {
    return [
      "state": worker.state,
      "error": worker.error,
      "peer": worker.peer,
      "heldMb": worker.heldMb,
      "ramMb": worker.availableMb,
      "bandwidth": 0.0,
      "throttled": ProcessInfo.processInfo.thermalState.rawValue >= ProcessInfo.ThermalState.serious.rawValue,
      "port": workerPort,
      "id": workerId(),
      "batteryUnrestricted": true,
      "notice": bonjour?.problem,
    ]
  }
}

/// A lasting id, so the main phone recognises this device when its address changes.
private func workerId() -> String {
  let key = "crewbit.workerId"
  if let id = UserDefaults.standard.string(forKey: key) { return id }
  let id = UUID().uuidString.lowercased()
  UserDefaults.standard.set(id, forKey: key)
  return id
}

/// This device's IPv4 address on Wi-Fi.
private func wifiAddress() -> String? {
  var list: UnsafeMutablePointer<ifaddrs>?
  guard getifaddrs(&list) == 0 else { return nil }
  defer { freeifaddrs(list) }
  var next = list
  while let item = next?.pointee {
    next = item.ifa_next
    guard let addr = item.ifa_addr, addr.pointee.sa_family == UInt8(AF_INET), String(cString: item.ifa_name) == "en0" else { continue }
    var host = [CChar](repeating: 0, count: Int(NI_MAXHOST))
    if getnameinfo(addr, socklen_t(addr.pointee.sa_len), &host, socklen_t(host.count), nil, 0, NI_NUMERICHOST) == 0 {
      return String(cString: host)
    }
  }
  return nil
}

/// Announces the helper on the Wi-Fi the way Android helpers do.
private final class BonjourAdvert: NSObject, NetServiceDelegate {
  private let service: NetService
  private(set) var problem: String?

  init(port: Int, ram: Double, id: String) {
    let model = UIDevice.current.model
    service = NetService(domain: "", type: "_privatelm._tcp.", name: "Thingkin \(model)", port: Int32(port))
    super.init()
    let txt = ["ram": String(Int(ram)), "model": model, "v": "rpc7", "id": id, "kind": model.lowercased()]
    service.setTXTRecord(NetService.data(fromTXTRecord: txt.mapValues { Data($0.utf8) }))
    service.delegate = self
    service.publish()
  }

  func stop() { service.stop() }

  func netService(_ sender: NetService, didNotPublish errorDict: [String: NSNumber]) {
    problem = "The main phone can't find this \(UIDevice.current.model) by itself. Allow Local Network for Thingkin in Settings → Privacy & Security."
  }
}

/// Tells the main phone about this helper every few seconds, so it adds it by itself.
private final class MainPhoneLink {
  private let port: Int
  private let id: String
  private let ram: () -> Double
  private let ready: () -> Bool
  private let queue = DispatchQueue(label: "crewbit.cluster-hello")
  private let lock = NSLock()
  // Guarded by `lock`.
  private var host: String?
  private var token: String?
  private var network: String?
  private var lastOk = Date.distantPast
  private var round = 0

  init(port: Int, id: String, ram: @escaping () -> Double, ready: @escaping () -> Bool) {
    self.port = port
    self.id = id
    self.ram = ram
    self.ready = ready
  }

  func join(host: String, token: String?, network: String?) {
    lock.lock()
    self.host = host
    self.token = token
    self.network = network
    lastOk = .distantPast
    round += 1
    let mine = round
    lock.unlock()
    queue.async { self.hello(mine) }
  }

  func leave() {
    lock.lock()
    host = nil
    token = nil
    network = nil
    lastOk = .distantPast
    round += 1
    lock.unlock()
  }

  func status() -> [String: Any?] {
    lock.lock()
    defer { lock.unlock() }
    let ip = wifiAddress()
    return [
      "role": host == nil ? "off" : "helper",
      "networkName": network,
      "passphrase": nil,
      "code": nil,
      "hostIp": host,
      "myIp": ip,
      "band": nil,
      "connected": Date().timeIntervalSince(lastOk) < 12,
      // The person still has to pick the main phone's network in Settings.
      "needsWifi": network != nil && ip?.hasPrefix(privateSubnet) != true,
      "error": nil,
      "supported": true,
    ]
  }

  private func hello(_ mine: Int) {
    lock.lock()
    let current = round == mine
    let target = host
    let secret = token
    lock.unlock()
    guard current, let target else { return }
    // Announce only once the main phone can actually use this helper.
    guard ready() else {
      queue.asyncAfter(deadline: .now() + 1) { self.hello(mine) }
      return
    }

    var body: [String: Any] = ["name": UIDevice.current.model, "port": port, "ramMb": ram(), "id": id]
    if let secret { body["token"] = secret }
    guard var line = try? JSONSerialization.data(withJSONObject: body) else { return }
    line.append(0x0A)

    let conn = NWConnection(host: NWEndpoint.Host(target), port: NWEndpoint.Port(rawValue: helloPort)!, using: .tcp)
    conn.start(queue: queue)
    conn.send(content: line, completion: .contentProcessed { _ in })
    conn.receive(minimumIncompleteLength: 2, maximumLength: 16) { data, _, _, _ in
      if let data, String(decoding: data, as: UTF8.self).hasPrefix("ok") {
        self.lock.lock()
        if self.round == mine { self.lastOk = Date() }
        self.lock.unlock()
      }
    }
    queue.asyncAfter(deadline: .now() + 4) { conn.cancel() }
    queue.asyncAfter(deadline: .now() + 5) { self.hello(mine) }
  }
}

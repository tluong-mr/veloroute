import Foundation
import CoreBluetooth

struct DiscoveredBLEDevice: Identifiable {
    let id: UUID
    let peripheral: CBPeripheral
    let name: String
    var rssi: Int
    let isTrainer: Bool
    let isHR: Bool
    var hasAdvertisedService: Bool
}

enum BLEScanFilter {
    case trainer
    case heartRate
}

final class BluetoothManager: NSObject, ObservableObject {
    // Standard BLE UUIDs
    static let ftmsService = CBUUID(string: "1826")
    static let indoorBikeDataChar = CBUUID(string: "2AD2")
    static let controlPointChar = CBUUID(string: "2AD9")
    static let supportedPowerRangeChar = CBUUID(string: "2AD8")

    static let cpsService = CBUUID(string: "1818")
    static let cpsMeasurementChar = CBUUID(string: "2A63")
    static let wahooTrainerChar = CBUUID(string: "A026E005-0A7D-4AB3-97FA-F1500F9FEB8B")

    static let hrsService = CBUUID(string: "180D")
    static let hrMeasurementChar = CBUUID(string: "2A37")

    @Published var bluetoothState: CBManagerState = .unknown
    @Published var isScanning = false
    @Published var activeScanFilter: BLEScanFilter = .trainer
    @Published var discoveredDevices: [DiscoveredBLEDevice] = []

    @Published var trainerConnected = false
    @Published var trainerName: String? = nil
    @Published var hrConnected = false
    @Published var hrName: String? = nil
    @Published var connectingDeviceID: UUID? = nil
    @Published var lastError: String? = nil

    @Published var livePower: Double = 0
    @Published var liveCadence: Double = 0
    @Published var liveHR: Double = 0
    @Published var logs: [String] = ["Ready. Click Connect Trainer (Saris H3, Wahoo, Zwift Hub) to pair."]

    var onTelemetryUpdate: ((Double, Double, Double?) -> Void)?

    private var central: CBCentralManager!
    private var trainerPeripheral: CBPeripheral?
    private var hrPeripheral: CBPeripheral?

    private var controlPoint: CBCharacteristic?
    private var wahooChar: CBCharacteristic?
    private var usingWahooLegacy = false

    private var minPower = 25
    private var maxPower = 2000
    private var lastSentErg: Int?
    private var lastSentGrade: Double?
    private var lastCommandTime: Date = .distantPast
    private var externalHRConnected = false

    override init() {
        super.init()
        central = CBCentralManager(delegate: self, queue: .main)
    }

    func log(_ msg: String) {
        let f = DateFormatter()
        f.timeStyle = .medium
        let line = "[\(f.string(from: Date()))] \(msg)"
        logs.append(line)
        if logs.count > 50 { logs.removeFirst(logs.count - 50) }
    }

    func startScan(for filter: BLEScanFilter) {
        activeScanFilter = filter
        discoveredDevices = []
        lastError = nil
        connectingDeviceID = nil
        guard central.state == .poweredOn else {
            let msg = "Bluetooth is not powered on (state: \(central.state.rawValue)). Check macOS Privacy & Security → Bluetooth."
            lastError = msg
            log(msg)
            return
        }
        isScanning = true

        // Include peripherals already connected to macOS Bluetooth
        let targetServices = filter == .trainer ? [Self.ftmsService, Self.cpsService] : [Self.hrsService]
        let alreadyConnected = central.retrieveConnectedPeripherals(withServices: targetServices)
        for p in alreadyConnected {
            let displayName = p.name ?? "BLE Device (\(p.identifier.uuidString.prefix(6)))"
            discoveredDevices.append(DiscoveredBLEDevice(
                id: p.identifier,
                peripheral: p,
                name: displayName,
                rssi: -40,
                isTrainer: filter == .trainer,
                isHR: filter == .heartRate,
                hasAdvertisedService: true
            ))
        }

        if filter == .trainer {
            log("Scanning for smart trainers (FTMS / Wahoo)...")
            central.scanForPeripherals(
                withServices: [Self.ftmsService, Self.cpsService],
                options: [CBCentralManagerScanOptionAllowDuplicatesKey: false]
            )
        } else {
            log("Scanning for Heart Rate Monitors (BLE 0x180D / Garmin)...")
            // Scan without strict service filter so watches like Garmin Fenix 7 appear by name
            central.scanForPeripherals(
                withServices: nil,
                options: [CBCentralManagerScanOptionAllowDuplicatesKey: false]
            )
        }
    }

    func stopScan() {
        if isScanning {
            central.stopScan()
            isScanning = false
        }
    }

    func connectTrainer(_ device: DiscoveredBLEDevice) {
        stopScan()
        lastError = nil
        connectingDeviceID = device.id
        if let existing = trainerPeripheral, existing.identifier != device.id {
            central.cancelPeripheralConnection(existing)
        }
        trainerPeripheral = device.peripheral
        device.peripheral.delegate = self
        log("Connecting to trainer: \(device.name)...")
        central.connect(device.peripheral, options: nil)
    }

    func disconnectTrainer() {
        if let p = trainerPeripheral {
            if let cp = controlPoint {
                p.writeValue(Data([0x08, 0x01]), for: cp, type: .withResponse)
            }
            central.cancelPeripheralConnection(p)
        }
        cleanupTrainer()
    }

    func connectHR(_ device: DiscoveredBLEDevice) {
        stopScan()
        lastError = nil
        connectingDeviceID = device.id
        if let existing = hrPeripheral, existing.identifier != device.id {
            central.cancelPeripheralConnection(existing)
        }
        hrPeripheral = device.peripheral
        device.peripheral.delegate = self
        log("Connecting to HR monitor: \(device.name)...")
        central.connect(device.peripheral, options: nil)
    }

    func disconnectHR() {
        if let p = hrPeripheral {
            central.cancelPeripheralConnection(p)
        }
        hrPeripheral = nil
        hrConnected = false
        hrName = nil
        externalHRConnected = false
        liveHR = 0
        log("Heart Rate monitor disconnected.")
    }

    private func cleanupTrainer() {
        trainerPeripheral = nil
        controlPoint = nil
        wahooChar = nil
        usingWahooLegacy = false
        trainerConnected = false
        trainerName = nil
        livePower = 0
        liveCadence = 0
        lastSentErg = nil
        lastSentGrade = nil
    }

    func setTargetPower(_ watts: Int, force: Bool = false) {
        guard trainerConnected, let p = trainerPeripheral else { return }
        let clamped = max(minPower, min(maxPower, watts))
        let now = Date()
        if !force && lastSentErg == clamped && now.timeIntervalSince(lastCommandTime) < 4.0 {
            return
        }
        if !force && now.timeIntervalSince(lastCommandTime) < 0.35 {
            return
        }
        lastSentErg = clamped
        lastSentGrade = nil
        lastCommandTime = now

        if usingWahooLegacy, let wc = wahooChar {
            var val = UInt16(clamped).littleEndian
            var data = Data([0x42])
            withUnsafeBytes(of: &val) { data.append(contentsOf: $0) }
            p.writeValue(data, for: wc, type: .withResponse)
            log("ERG → \(clamped) W (Wahoo)")
        } else if let cp = controlPoint {
            var val = Int16(clamped).littleEndian
            var data = Data([0x05])
            withUnsafeBytes(of: &val) { data.append(contentsOf: $0) }
            p.writeValue(data, for: cp, type: .withResponse)
            log("ERG → \(clamped) W")
        }
    }

    func setSimGrade(_ gradePct: Double, force: Bool = false) {
        guard trainerConnected, let p = trainerPeripheral else { return }
        let clamped = max(-10.0, min(20.0, (gradePct * 10.0).rounded() / 10.0))
        let now = Date()
        if !force && lastSentGrade == clamped && now.timeIntervalSince(lastCommandTime) < 4.0 {
            return
        }
        if !force && now.timeIntervalSince(lastCommandTime) < 0.45 {
            return
        }
        lastSentGrade = clamped
        lastSentErg = nil
        lastCommandTime = now

        if usingWahooLegacy, let wc = wahooChar {
            let frac = max(-1.0, min(1.0, clamped / 100.0))
            var encoded = UInt16(((frac + 1.0) * 32768.0).rounded()).littleEndian
            var data = Data([0x46])
            withUnsafeBytes(of: &encoded) { data.append(contentsOf: $0) }
            p.writeValue(data, for: wc, type: .withResponse)
            log(String(format: "SIM → %+.1f%% (Wahoo)", clamped))
        } else if let cp = controlPoint {
            var wind = Int16(0).littleEndian
            var grade = Int16((clamped * 100.0).rounded()).littleEndian
            var data = Data([0x11])
            withUnsafeBytes(of: &wind) { data.append(contentsOf: $0) }
            withUnsafeBytes(of: &grade) { data.append(contentsOf: $0) }
            data.append(40) // Crr = 0.0040
            data.append(51) // Cw = 0.51 kg/m
            p.writeValue(data, for: cp, type: .withResponse)
            log(String(format: "SIM → %+.1f%% grade", clamped))
        }
    }
}

extension BluetoothManager: CBCentralManagerDelegate {
    func centralManagerDidUpdateState(_ central: CBCentralManager) {
        bluetoothState = central.state
        if central.state == .poweredOn {
            log("macOS CoreBluetooth ready.")
        }
    }

    func centralManager(
        _ central: CBCentralManager,
        didDiscover peripheral: CBPeripheral,
        advertisementData: [String: Any],
        rssi RSSI: NSNumber
    ) {
        let name = peripheral.name ?? (advertisementData[CBAdvertisementDataLocalNameKey] as? String) ?? ""
        let services = (advertisementData[CBAdvertisementDataServiceUUIDsKey] as? [CBUUID]) ?? []
        let hasFTMS = services.contains(Self.ftmsService)
        let hasCPS = services.contains(Self.cpsService)
        let hasHRS = services.contains(Self.hrsService)
        let lower = name.lowercased()

        let looksLikeHR = hasHRS ||
            lower.contains("fenix") || lower.contains("fēnix") ||
            lower.contains("garmin") || lower.contains("forerunner") ||
            lower.contains("tickr") || lower.contains("polar") ||
            lower.contains("hrm") || lower.contains("coospo") ||
            lower.contains("magene") || lower.contains("heart")

        if activeScanFilter == .heartRate && !looksLikeHR {
            return
        }
        if activeScanFilter == .trainer && !hasFTMS && !hasCPS {
            return
        }

        let displayName = name.isEmpty ? "BLE Device (\(peripheral.identifier.uuidString.prefix(6)))" : name
        let hasService = activeScanFilter == .trainer ? (hasFTMS || hasCPS) : hasHRS
        if let idx = discoveredDevices.firstIndex(where: { $0.id == peripheral.identifier }) {
            discoveredDevices[idx].rssi = RSSI.intValue
            if hasService { discoveredDevices[idx].hasAdvertisedService = true }
        } else {
            discoveredDevices.append(DiscoveredBLEDevice(
                id: peripheral.identifier,
                peripheral: peripheral,
                name: displayName,
                rssi: RSSI.intValue,
                isTrainer: hasFTMS || hasCPS,
                isHR: looksLikeHR,
                hasAdvertisedService: hasService
            ))
            discoveredDevices.sort {
                if $0.hasAdvertisedService != $1.hasAdvertisedService {
                    return $0.hasAdvertisedService && !$1.hasAdvertisedService
                }
                return $0.rssi > $1.rssi
            }
        }
    }

    func centralManager(_ central: CBCentralManager, didConnect peripheral: CBPeripheral) {
        if peripheral.identifier == trainerPeripheral?.identifier {
            trainerConnected = true
            trainerName = peripheral.name ?? "Smart Trainer"
            connectingDeviceID = nil
            lastError = nil
            log("Connected to \(trainerName!). Discovering FTMS services...")
            peripheral.discoverServices([Self.ftmsService, Self.cpsService])
        } else if peripheral.identifier == hrPeripheral?.identifier {
            hrName = peripheral.name ?? "HR Monitor"
            log("Connected to \(hrName!). Checking for Heart Rate service (0x180D)...")
            peripheral.discoverServices([Self.hrsService])
        }
    }

    func centralManager(_ central: CBCentralManager, didFailToConnect peripheral: CBPeripheral, error: Error?) {
        connectingDeviceID = nil
        let msg = "Failed to connect to \(peripheral.name ?? "device"): \(error?.localizedDescription ?? "Unknown error")"
        lastError = msg
        log(msg)
    }

    func centralManager(_ central: CBCentralManager, didDisconnectPeripheral peripheral: CBPeripheral, error: Error?) {
        if connectingDeviceID == peripheral.identifier {
            connectingDeviceID = nil
        }
        if peripheral.identifier == trainerPeripheral?.identifier {
            log("Trainer disconnected.")
            cleanupTrainer()
        } else if peripheral.identifier == hrPeripheral?.identifier {
            log("HR monitor disconnected.")
            hrPeripheral = nil
            hrConnected = false
            hrName = nil
            externalHRConnected = false
            liveHR = 0
        }
    }
}

extension BluetoothManager: CBPeripheralDelegate {
    func peripheral(_ peripheral: CBPeripheral, didDiscoverServices error: Error?) {
        if let error = error {
            connectingDeviceID = nil
            let msg = "Service discovery failed: \(error.localizedDescription)"
            lastError = msg
            log(msg)
            return
        }
        guard let services = peripheral.services else { return }
        if peripheral.identifier == trainerPeripheral?.identifier {
            if let ftms = services.first(where: { $0.uuid == Self.ftmsService }) {
                usingWahooLegacy = false
                peripheral.discoverCharacteristics(
                    [Self.indoorBikeDataChar, Self.controlPointChar, Self.supportedPowerRangeChar],
                    for: ftms
                )
            } else if let cps = services.first(where: { $0.uuid == Self.cpsService }) {
                usingWahooLegacy = true
                peripheral.discoverCharacteristics(
                    [Self.cpsMeasurementChar, Self.wahooTrainerChar],
                    for: cps
                )
            } else {
                let msg = "No FTMS or Wahoo service found on \(peripheral.name ?? "device")."
                lastError = msg
                log(msg)
                disconnectTrainer()
            }
        } else if peripheral.identifier == hrPeripheral?.identifier {
            if let hrs = services.first(where: { $0.uuid == Self.hrsService }) {
                hrConnected = true
                externalHRConnected = true
                connectingDeviceID = nil
                lastError = nil
                peripheral.discoverCharacteristics([Self.hrMeasurementChar], for: hrs)
            } else {
                connectingDeviceID = nil
                let msg = "\(peripheral.name ?? "Watch") is not broadcasting Heart Rate (0x180D). Turn on Broadcast Heart Rate on your Garmin watch and try again."
                lastError = msg
                log(msg)
                disconnectHR()
            }
        }
    }

    func peripheral(_ peripheral: CBPeripheral, didDiscoverCharacteristicsFor service: CBService, error: Error?) {
        guard let chars = service.characteristics else { return }
        for c in chars {
            switch c.uuid {
            case Self.indoorBikeDataChar:
                peripheral.setNotifyValue(true, for: c)
                log("Subscribed to FTMS Indoor Bike Data.")
            case Self.controlPointChar:
                controlPoint = c
                peripheral.setNotifyValue(true, for: c)
                // Request Control (0x00) then Start/Resume (0x07)
                peripheral.writeValue(Data([0x00]), for: c, type: .withResponse)
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) { [weak self] in
                    guard let self = self, let cp = self.controlPoint else { return }
                    peripheral.writeValue(Data([0x07]), for: cp, type: .withResponse)
                    self.log("Trainer control acquired (ERG/SIM ready).")
                }
            case Self.supportedPowerRangeChar:
                peripheral.readValue(for: c)
            case Self.cpsMeasurementChar:
                peripheral.setNotifyValue(true, for: c)
            case Self.wahooTrainerChar:
                wahooChar = c
                peripheral.setNotifyValue(true, for: c)
                peripheral.writeValue(Data([0x20, 0xEE, 0xFC]), for: c, type: .withResponse)
                log("Wahoo legacy trainer control unlocked.")
            case Self.hrMeasurementChar:
                peripheral.setNotifyValue(true, for: c)
                log("Subscribed to Heart Rate (0x2A37).")
            default:
                break
            }
        }
    }

    func peripheral(_ peripheral: CBPeripheral, didUpdateValueFor characteristic: CBCharacteristic, error: Error?) {
        guard let data = characteristic.value, !data.isEmpty else { return }
        let bytes = [UInt8](data)

        switch characteristic.uuid {
        case Self.supportedPowerRangeChar:
            if bytes.count >= 6 {
                minPower = Int(Int16(bitPattern: UInt16(bytes[0]) | (UInt16(bytes[1]) << 8)))
                maxPower = Int(Int16(bitPattern: UInt16(bytes[2]) | (UInt16(bytes[3]) << 8)))
                log("Power range: \(minPower)W – \(maxPower)W")
            }

        case Self.indoorBikeDataChar:
            guard bytes.count >= 2 else { return }
            let flags = UInt16(bytes[0]) | (UInt16(bytes[1]) << 8)
            var offset = 2
            if (flags & 0x0001) == 0 && offset + 2 <= bytes.count { offset += 2 } // Instant speed
            if (flags & 0x0002) != 0 && offset + 2 <= bytes.count { offset += 2 } // Avg speed
            if (flags & 0x0004) != 0 && offset + 2 <= bytes.count {
                let rawCad = UInt16(bytes[offset]) | (UInt16(bytes[offset + 1]) << 8)
                liveCadence = Double(rawCad) * 0.5
                offset += 2
            }
            if (flags & 0x0008) != 0 && offset + 2 <= bytes.count { offset += 2 }
            if (flags & 0x0010) != 0 && offset + 3 <= bytes.count { offset += 3 }
            if (flags & 0x0020) != 0 && offset + 2 <= bytes.count { offset += 2 }
            if (flags & 0x0040) != 0 && offset + 2 <= bytes.count {
                let rawPow = Int16(bitPattern: UInt16(bytes[offset]) | (UInt16(bytes[offset + 1]) << 8))
                livePower = max(0, Double(rawPow))
                offset += 2
            }
            if (flags & 0x0080) != 0 && offset + 2 <= bytes.count { offset += 2 }
            if (flags & 0x0100) != 0 && offset + 5 <= bytes.count { offset += 5 }
            if (flags & 0x0200) != 0 && offset + 1 <= bytes.count && !externalHRConnected {
                let hr = Double(bytes[offset])
                if hr > 0 { liveHR = hr }
            }
            onTelemetryUpdate?(livePower, liveCadence, externalHRConnected ? nil : liveHR)

        case Self.cpsMeasurementChar:
            if bytes.count >= 4 {
                let rawPow = Int16(bitPattern: UInt16(bytes[2]) | (UInt16(bytes[3]) << 8))
                livePower = max(0, Double(rawPow))
                onTelemetryUpdate?(livePower, liveCadence, nil)
            }

        case Self.hrMeasurementChar:
            guard bytes.count >= 2 else { return }
            let is16Bit = (bytes[0] & 0x01) != 0
            if is16Bit && bytes.count >= 3 {
                liveHR = Double(UInt16(bytes[1]) | (UInt16(bytes[2]) << 8))
            } else {
                liveHR = Double(bytes[1])
            }

        default:
            break
        }
    }
}

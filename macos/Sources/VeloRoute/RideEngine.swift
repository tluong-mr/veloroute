import Foundation
import Combine
import SwiftUI
import AppKit
import UniformTypeIdentifiers

enum TrainerMode: String, CaseIterable, Identifiable {
    case ergReplay = "ERG Replay"
    case ergManual = "Manual ERG"
    case simGrade = "SIM Grade"

    var id: String { rawValue }
}

enum PowerSmoothing: String, CaseIterable, Identifiable {
    case p3s = "3s (Responsive)"
    case p10s = "10s (Smooth)"
    case p30s = "30s (Steady)"

    var id: String { rawValue }
}

@MainActor
final class RideEngine: ObservableObject {
    let ble = BluetoothManager()
    let store = RouteLibraryStore()

    @Published var summaries: [RouteSummary] = []
    @Published var route: ParsedRoute?
    @Published var riderSample: RouteSample?
    @Published var ghostSample: RouteSample?

    @Published var isRunning = false
    @Published var mode: TrainerMode = .ergReplay
    @Published var intensityPct: Double = 100
    @Published var smoothing: PowerSmoothing = .p10s
    @Published var manualErgWatts: Double = 150
    @Published var trainerDifficultyPct: Double = 100
    @Published var cameraMode: CameraMode = .chase3d
    @Published var cameraRevision: Int = 0

    @Published var distM: Double = 0
    @Published var elapsedSec: Double = 0
    @Published var speedMps: Double = 0

    // Settings (persisted in UserDefaults)
    @Published var units: UnitSystem = .imperial {
        didSet { UserDefaults.standard.set(units.rawValue, forKey: "vr_units") }
    }
    @Published var ftp: Double = 200 {
        didSet { UserDefaults.standard.set(ftp, forKey: "vr_ftp") }
    }
    @Published var totalMassKg: Double = 84 {
        didSet { UserDefaults.standard.set(totalMassKg, forKey: "vr_mass") }
    }

    private var recordedSamples: [RecordedSample] = []
    private var lastRecordSec = -1
    private var tickTimer: Timer?
    private var lastTick = Date()
    private let isoFormatter = ISO8601DateFormatter()
    private var bleCancellable: AnyCancellable?

    init() {
        if let u = UserDefaults.standard.string(forKey: "vr_units"), let parsed = UnitSystem(rawValue: u) {
            units = parsed
        }
        let savedFtp = UserDefaults.standard.double(forKey: "vr_ftp")
        if savedFtp >= 80 { ftp = savedFtp }
        let savedMass = UserDefaults.standard.double(forKey: "vr_mass")
        if savedMass >= 45 { totalMassKg = savedMass }

        bleCancellable = ble.objectWillChange.sink { [weak self] _ in
            self?.objectWillChange.send()
        }

        ble.onTelemetryUpdate = { [weak self] power, _, _ in
            Task { @MainActor in
                guard let self = self else { return }
                if !self.isRunning && power > 20 {
                    self.isRunning = true
                }
            }
        }

        refreshLibrary()
        loadInitialRoute()
        startLoop()
    }

    func refreshLibrary() {
        summaries = store.listSummaries()
    }

    private func loadInitialRoute() {
        let lastFile = UserDefaults.standard.string(forKey: "vr_last_route")
        let chosen = summaries.first(where: { $0.filename == lastFile })
            ?? summaries.first(where: { $0.filename == "Default.gpx" })
            ?? summaries.first
        if let c = chosen {
            loadRoute(c)
        }
    }

    func loadRoute(_ summary: RouteSummary) {
        do {
            let data = try Data(contentsOf: summary.url)
            let parsed = try GPXParser.parse(data: data, filename: summary.filename)
            route = parsed
            isRunning = false
            distM = 0
            elapsedSec = 0
            speedMps = 0
            recordedSamples = []
            lastRecordSec = -1
            riderSample = parsed.sample(atDistance: 0)
            ghostSample = parsed.ghost(atElapsedSec: 0)
            cameraRevision += 1
            UserDefaults.standard.set(summary.filename, forKey: "vr_last_route")
            let d = CyclingPhysics.formatDistance(parsed.totalDistanceM, units: units)
            ble.log("Loaded \"\(parsed.name)\": \(d.value) \(d.unit), avg \(parsed.avgPower)W")
        } catch {
            ble.log("Error loading \(summary.filename): \(error.localizedDescription)")
        }
    }

    func seek(toDistM target: Double) {
        guard let route = route else { return }
        distM = max(0, min(route.totalDistanceM, target))
        let s = route.sample(atDistance: distM)
        elapsedSec = s.elapsedSec
        riderSample = s
        ghostSample = route.ghost(atElapsedSec: elapsedSec)
        cameraRevision += 1
        sendTrainerCommand(sample: s, force: true)
    }

    func resetRide() {
        isRunning = false
        distM = 0
        elapsedSec = 0
        speedMps = 0
        recordedSamples = []
        lastRecordSec = -1
        if let route = route {
            riderSample = route.sample(atDistance: 0)
            ghostSample = route.ghost(atElapsedSec: 0)
            cameraRevision += 1
        }
    }

    func togglePlayPause() {
        isRunning.toggle()
        if isRunning, let s = riderSample {
            sendTrainerCommand(sample: s, force: true)
        }
    }

    func cycleCamera() {
        cameraMode = cameraMode.next
        cameraRevision += 1
    }

    func targetErgWatts(for sample: RouteSample) -> Int {
        if mode == .ergManual {
            return Int(manualErgWatts.rounded())
        }
        let base: Double
        switch smoothing {
        case .p3s: base = sample.power3s
        case .p10s: base = sample.power10s
        case .p30s: base = sample.power30s
        }
        let scaled = (max(55, base) * intensityPct / 100.0).rounded()
        return max(40, min(800, Int(scaled)))
    }

    func sendTrainerCommand(sample: RouteSample, force: Bool = false) {
        guard ble.trainerConnected else { return }
        if mode == .simGrade {
            let grade = sample.grade * trainerDifficultyPct / 100.0
            ble.setSimGrade(grade, force: force)
        } else {
            ble.setTargetPower(targetErgWatts(for: sample), force: force)
        }
    }

    func adjustManualErg(delta: Double) {
        manualErgWatts = max(40, min(500, ((manualErgWatts + delta) / 5.0).rounded() * 5.0))
        if mode == .ergManual, let s = riderSample {
            sendTrainerCommand(sample: s, force: true)
        }
    }

    func importGpxViaPanel() {
        let panel = NSOpenPanel()
        panel.allowedContentTypes = [UTType(filenameExtension: "gpx") ?? .xml]
        panel.allowsMultipleSelection = true
        panel.canChooseDirectories = false
        panel.message = "Select one or more .gpx files to add to your VeloRoute library"
        if panel.runModal() == .OK {
            for url in panel.urls {
                do {
                    _ = try store.importGpx(from: url)
                    ble.log("Imported \(url.lastPathComponent) into Route Library.")
                } catch {
                    ble.log("Import failed: \(error.localizedDescription)")
                }
            }
            refreshLibrary()
        }
    }

    func renameRoute(_ summary: RouteSummary, to newName: String) {
        let trimmed = newName.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, trimmed != summary.name else { return }
        do {
            try store.renameRoute(at: summary.url, newName: trimmed)
            if route?.filename == summary.filename {
                route?.name = trimmed
            }
            ble.log("Renamed \(summary.filename) → \"\(trimmed)\".")
            refreshLibrary()
        } catch {
            ble.log("Rename failed: \(error.localizedDescription)")
        }
    }

    func deleteRoute(_ summary: RouteSummary) {
        do {
            try store.deleteRoute(at: summary.url)
            ble.log("Deleted \(summary.filename).")
            refreshLibrary()
        } catch {
            ble.log("Delete failed: \(error.localizedDescription)")
        }
    }

    func exportRideViaPanel() {
        guard recordedSamples.count >= 2 else {
            ble.log("Ride for a few seconds before exporting a GPX file.")
            return
        }
        let xml = GPXParser.exportGpx(samples: recordedSamples, routeName: route?.name ?? "Virtual Ride")
        let panel = NSSavePanel()
        panel.allowedContentTypes = [UTType(filenameExtension: "gpx") ?? .xml]
        let dateStr = String(isoFormatter.string(from: Date()).prefix(10))
        panel.nameFieldStringValue = "VeloRoute_\(dateStr).gpx"
        if panel.runModal() == .OK, let url = panel.url {
            do {
                try xml.write(to: url, atomically: true, encoding: .utf8)
                ble.log("Exported \(recordedSamples.count)s ride to \(url.lastPathComponent).")
            } catch {
                ble.log("Export failed: \(error.localizedDescription)")
            }
        }
    }

    private func startLoop() {
        lastTick = Date()
        tickTimer = Timer.scheduledTimer(withTimeInterval: 0.1, repeats: true) { [weak self] _ in
            Task { @MainActor in
                self?.step()
            }
        }
    }

    private func step() {
        let now = Date()
        let dt = min(0.5, max(0, now.timeIntervalSince(lastTick)))
        lastTick = now

        guard let route = route else { return }
        guard isRunning || speedMps > 0.05 else { return }

        let cur = route.sample(atDistance: distM)
        if isRunning {
            elapsedSec += dt
            speedMps = CyclingPhysics.stepSpeed(
                speedMps: speedMps,
                powerWatts: ble.livePower,
                gradePct: cur.grade,
                totalMassKg: totalMassKg,
                dtSec: dt
            )
            distM = min(route.totalDistanceM, distM + speedMps * dt)

            let secBucket = Int(elapsedSec)
            if secBucket > lastRecordSec {
                lastRecordSec = secBucket
                recordedSamples.append(RecordedSample(
                    lat: cur.lat, lon: cur.lon, ele: cur.ele,
                    timeIso: isoFormatter.string(from: now),
                    power: ble.livePower, hr: ble.liveHR, cad: ble.liveCadence
                ))
            }

            if distM >= route.totalDistanceM {
                isRunning = false
                ble.log("Route complete! Click Export to save your GPX for Strava.")
            }
        } else {
            speedMps = max(0, speedMps - 4.0 * dt)
        }

        let next = route.sample(atDistance: distM)
        riderSample = next
        ghostSample = route.ghost(atElapsedSec: elapsedSec)

        if isRunning && ble.trainerConnected {
            sendTrainerCommand(sample: next, force: false)
        }
    }
}

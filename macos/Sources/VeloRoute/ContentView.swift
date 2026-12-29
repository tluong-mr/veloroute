import SwiftUI

struct ContentView: View {
    @StateObject private var engine = RideEngine()
    @State private var showBleSheet: BLEScanFilter? = nil
    @State private var showRoutesSheet = false
    @State private var showSettingsSheet = false

    var body: some View {
        ZStack {
            // Native Apple Metal 3D Satellite MapKit
            MapKitView(
                route: engine.route,
                riderSample: engine.riderSample,
                ghostSample: engine.ghostSample,
                cameraMode: engine.cameraMode,
                cameraRevision: engine.cameraRevision
            )
            .ignoresSafeArea()

            // Translucent Native macOS HUD
            VStack(spacing: 12) {
                topBar
                HStack(alignment: .top) {
                    Spacer()
                    trainerControlPanel
                }
                Spacer()
                elevationBar
            }
            .padding(16)
        }
        .preferredColorScheme(.dark)
        .sheet(item: $showBleSheet) { filter in
            BluetoothPickerSheet(ble: engine.ble, filter: filter)
        }
        .sheet(isPresented: $showRoutesSheet) {
            RouteLibrarySheet(engine: engine)
        }
        .sheet(isPresented: $showSettingsSheet) {
            SettingsSheet(engine: engine)
        }
    }

    private var topBar: some View {
        HStack(alignment: .top, spacing: 12) {
            // Power / Cadence / HR
            let zone = CyclingPhysics.powerZone(watts: engine.ble.livePower, ftp: engine.ftp)
            HStack(spacing: 16) {
                VStack(alignment: .leading, spacing: 4) {
                    HStack(alignment: .firstTextBaseline, spacing: 4) {
                        Text("\(Int(engine.ble.livePower.rounded()))")
                            .font(.system(size: 38, weight: .heavy, design: .rounded))
                            .monospacedDigit()
                        Text("W")
                            .font(.caption.bold())
                            .foregroundStyle(.secondary)
                    }
                    HStack(spacing: 6) {
                        Text("Z\(zone.zone) \(zone.name)")
                            .font(.system(size: 10, weight: .bold))
                            .foregroundStyle(.black)
                            .padding(.horizontal, 6)
                            .padding(.vertical, 2)
                            .background(zone.color, in: Capsule())
                        Text(targetSummary)
                            .font(.system(size: 11, weight: .semibold))
                            .foregroundStyle(.secondary)
                    }
                }
                .padding(.trailing, 12)
                .overlay(alignment: .trailing) {
                    Rectangle().fill(.white.opacity(0.15)).frame(width: 1)
                }

                metricMini(label: "CADENCE", value: "\(Int(engine.ble.liveCadence.rounded()))", unit: "RPM")
                metricMini(label: "HEART RATE", value: engine.ble.liveHR > 0 ? "\(Int(engine.ble.liveHR.rounded()))" : "--", unit: "BPM")
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 10)
            .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 14))
            .overlay(RoundedRectangle(cornerRadius: 14).stroke(.white.opacity(0.18), lineWidth: 1))

            // Center Speed / Distance / Time / Grade / Ghost
            let spd = CyclingPhysics.formatSpeed(engine.speedMps, units: engine.units)
            let done = CyclingPhysics.formatDistance(engine.distM, units: engine.units)
            let total = CyclingPhysics.formatDistance(engine.route?.totalDistanceM ?? 0, units: engine.units)
            let ele = CyclingPhysics.formatElevation(engine.riderSample?.ele ?? 0, units: engine.units)
            let grade = engine.riderSample?.grade ?? 0

            HStack(spacing: 18) {
                centerMetric(label: "SPEED", value: spd.value, sub: spd.unit)
                centerMetric(label: "DISTANCE", value: done.value, sub: "of \(total.value) \(total.unit)")
                centerMetric(label: "TIME", value: CyclingPhysics.formatDuration(engine.elapsedSec), sub: "\(ele.value) \(ele.unit)")
                VStack(spacing: 2) {
                    Text("GRADE").font(.system(size: 10, weight: .bold)).foregroundStyle(.secondary)
                    Text(String(format: "%+.1f%%", grade))
                        .font(.system(size: 20, weight: .heavy, design: .rounded))
                        .monospacedDigit()
                        .foregroundStyle(CyclingPhysics.gradeColor(grade))
                    Text("Slope").font(.system(size: 10)).foregroundStyle(.secondary)
                }
                VStack(spacing: 3) {
                    Text("VS GHOST").font(.system(size: 10, weight: .bold)).foregroundStyle(.secondary)
                    Text(ghostDeltaText)
                        .font(.system(size: 12, weight: .bold))
                        .monospacedDigit()
                        .foregroundStyle(Color(red: 0.91, green: 0.84, blue: 1.0))
                        .padding(.horizontal, 8)
                        .padding(.vertical, 3)
                        .background(Color.purple.opacity(0.25), in: Capsule())
                        .overlay(Capsule().stroke(Color.purple.opacity(0.55), lineWidth: 1))
                }
            }
            .padding(.horizontal, 18)
            .padding(.vertical, 10)
            .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 14))
            .overlay(RoundedRectangle(cornerRadius: 14).stroke(.white.opacity(0.18), lineWidth: 1))

            Spacer()

            // Top Right Action Buttons
            HStack(spacing: 8) {
                Button {
                    if engine.ble.trainerConnected {
                        engine.ble.disconnectTrainer()
                    } else {
                        showBleSheet = .trainer
                    }
                } label: {
                    HStack(spacing: 6) {
                        Circle()
                            .fill(engine.ble.trainerConnected ? Color.green : Color.white.opacity(0.5))
                            .frame(width: 8, height: 8)
                        Text(engine.ble.trainerConnected ? (engine.ble.trainerName ?? "Connected") : "Connect Trainer")
                    }
                    .font(.system(size: 12, weight: .semibold))
                    .padding(.horizontal, 12)
                    .padding(.vertical, 8)
                    .background(engine.ble.trainerConnected ? Color.green.opacity(0.28) : Color.blue.opacity(0.85), in: RoundedRectangle(cornerRadius: 10))
                    .overlay(RoundedRectangle(cornerRadius: 10).stroke(.white.opacity(0.25), lineWidth: 1))
                }
                .buttonStyle(.plain)

                Button {
                    if engine.ble.hrConnected {
                        engine.ble.disconnectHR()
                    } else {
                        showBleSheet = .heartRate
                    }
                } label: {
                    HStack(spacing: 6) {
                        Circle()
                            .fill(engine.ble.hrConnected ? Color.green : Color.gray)
                            .frame(width: 8, height: 8)
                        Text("HR")
                    }
                    .font(.system(size: 12, weight: .semibold))
                    .padding(.horizontal, 10)
                    .padding(.vertical, 8)
                    .background(engine.ble.hrConnected ? Color.green.opacity(0.25) : Color.black.opacity(0.55), in: RoundedRectangle(cornerRadius: 10))
                    .overlay(RoundedRectangle(cornerRadius: 10).stroke(.white.opacity(0.2), lineWidth: 1))
                }
                .buttonStyle(.plain)

                glassButton("Cam: \(engine.cameraMode.rawValue)") { engine.cycleCamera() }
                glassButton("Routes (\(engine.summaries.count))") {
                    engine.refreshLibrary()
                    showRoutesSheet = true
                }
                glassButton("Settings") { showSettingsSheet = true }
            }
        }
    }

    private var trainerControlPanel: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text(engine.ble.trainerConnected ? "\(engine.ble.trainerName ?? "TRAINER") CONTROL" : "TRAINER CONTROL")
                    .font(.system(size: 11, weight: .heavy))
                    .foregroundStyle(Color(red: 0.22, green: 0.74, blue: 0.97))
                Spacer()
                Text(engine.route?.name ?? "No Route")
                    .font(.system(size: 11))
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
            }

            Picker("", selection: $engine.mode) {
                ForEach(TrainerMode.allCases) { m in
                    Text(m.rawValue).tag(m)
                }
            }
            .pickerStyle(.segmented)
            .onChange(of: engine.mode) { _, _ in
                if let s = engine.riderSample { engine.sendTrainerCommand(sample: s, force: true) }
            }

            if engine.mode == .ergReplay {
                VStack(alignment: .leading, spacing: 6) {
                    HStack {
                        Text("GPX Intensity").font(.caption)
                        Spacer()
                        Text("\(Int(engine.intensityPct))%").font(.caption.bold()).monospacedDigit()
                    }
                    Slider(value: $engine.intensityPct, in: 50...150, step: 5) { _ in
                        if let s = engine.riderSample { engine.sendTrainerCommand(sample: s, force: true) }
                    }
                    HStack {
                        Text("Smoothing").font(.caption)
                        Spacer()
                        Picker("", selection: $engine.smoothing) {
                            ForEach(PowerSmoothing.allCases) { s in Text(s.rawValue).tag(s) }
                        }
                        .frame(width: 130)
                    }
                    HStack {
                        Text("Recorded GPX Power").font(.caption).foregroundStyle(.secondary)
                        Spacer()
                        Text("\(Int((engine.riderSample?.power10s ?? 0).rounded())) W")
                            .font(.caption.bold())
                            .foregroundStyle(.yellow)
                    }
                }
            } else if engine.mode == .ergManual {
                VStack(alignment: .leading, spacing: 6) {
                    HStack {
                        Text("Target Power").font(.caption)
                        Spacer()
                        Text("\(Int(engine.manualErgWatts)) W")
                            .font(.caption.bold())
                            .foregroundStyle(Color(red: 0.22, green: 0.74, blue: 0.97))
                    }
                    Slider(value: $engine.manualErgWatts, in: 40...500, step: 5) { _ in
                        if let s = engine.riderSample { engine.sendTrainerCommand(sample: s, force: true) }
                    }
                    HStack(spacing: 6) {
                        ForEach([-25.0, -5.0, 5.0, 25.0], id: \.self) { delta in
                            Button(delta > 0 ? "+\(Int(delta))W" : "\(Int(delta))W") {
                                engine.adjustManualErg(delta: delta)
                            }
                            .frame(maxWidth: .infinity)
                        }
                    }
                }
            } else {
                VStack(alignment: .leading, spacing: 6) {
                    HStack {
                        Text("Trainer Difficulty").font(.caption)
                        Spacer()
                        Text("\(Int(engine.trainerDifficultyPct))%").font(.caption.bold())
                    }
                    Slider(value: $engine.trainerDifficultyPct, in: 25...100, step: 5) { _ in
                        if let s = engine.riderSample { engine.sendTrainerCommand(sample: s, force: true) }
                    }
                    let sent = (engine.riderSample?.grade ?? 0) * engine.trainerDifficultyPct / 100.0
                    HStack {
                        Text("Grade Sent to Trainer").font(.caption).foregroundStyle(.secondary)
                        Spacer()
                        Text(String(format: "%+.1f%%", sent)).font(.caption.bold()).foregroundStyle(.green)
                    }
                }
            }

            Divider().opacity(0.25)

            HStack(spacing: 8) {
                Button(engine.isRunning ? "⏸ Pause" : "▶ Start Ride") {
                    engine.togglePlayPause()
                }
                .buttonStyle(.borderedProminent)
                .tint(engine.isRunning ? .blue : .orange)
                .frame(maxWidth: .infinity)

                Button("Reset") { engine.resetRide() }
                Button("Export") { engine.exportRideViaPanel() }
            }

            // Bluetooth Log
            ScrollView {
                VStack(alignment: .leading, spacing: 2) {
                    ForEach(Array(engine.ble.logs.suffix(12).enumerated()), id: \.offset) { _, line in
                        Text(line)
                            .font(.system(size: 10, design: .monospaced))
                            .foregroundStyle(.white.opacity(0.8))
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                }
                .padding(8)
            }
            .frame(height: 88)
            .background(Color.black.opacity(0.55), in: RoundedRectangle(cornerRadius: 8))
        }
        .padding(14)
        .frame(width: 295)
        .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 14))
        .overlay(RoundedRectangle(cornerRadius: 14).stroke(.white.opacity(0.18), lineWidth: 1))
    }

    private var elevationBar: some View {
        VStack(spacing: 6) {
            HStack {
                Text("Route Profile · Click or drag to jump to any segment")
                    .font(.system(size: 11))
                    .foregroundStyle(.secondary)
                Spacer()
                HStack(spacing: 12) {
                    legendDot(color: .orange, label: "Completed")
                    legendDot(color: Color(red: 0.22, green: 0.74, blue: 0.97), label: "Elevation")
                    legendDot(color: .yellow, label: "GPX Power")
                    legendDot(color: .purple, label: "Ghost")
                }
                .font(.system(size: 11))
                .foregroundStyle(.secondary)
            }

            ElevationProfileCanvas(
                route: engine.route,
                riderDistM: engine.distM,
                ghostDistM: engine.ghostSample?.dist ?? 0,
                units: engine.units,
                onSeek: { dist in engine.seek(toDistM: dist) }
            )
            .frame(height: 78)
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 10)
        .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 14))
        .overlay(RoundedRectangle(cornerRadius: 14).stroke(.white.opacity(0.18), lineWidth: 1))
    }

    private var targetSummary: String {
        guard let s = engine.riderSample else { return "ERG -- W" }
        if engine.mode == .simGrade {
            let g = s.grade * engine.trainerDifficultyPct / 100.0
            return String(format: "SIM %+.1f%%", g)
        }
        return "ERG \(engine.targetErgWatts(for: s)) W"
    }

    private var ghostDeltaText: String {
        guard let g = engine.ghostSample else { return "EVEN" }
        let deltaM = engine.distM - g.dist
        if abs(deltaM) < 8 { return "EVEN" }
        let sign = deltaM > 0 ? "+" : "-"
        let absM = abs(deltaM)
        if engine.units == .metric {
            return absM >= 1000 ? String(format: "%@%.2f km", sign, absM / 1000) : "\(sign)\(Int(absM.rounded())) m"
        }
        let ft = absM * 3.28084
        return ft >= 1000 ? String(format: "%@%.2f mi", sign, absM / 1609.344) : "\(sign)\(Int(ft.rounded())) ft"
    }

    private func metricMini(label: String, value: String, unit: String) -> some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(label).font(.system(size: 10, weight: .bold)).foregroundStyle(.secondary)
            Text(value).font(.system(size: 22, weight: .bold, design: .rounded)).monospacedDigit()
            Text(unit).font(.system(size: 10)).foregroundStyle(.secondary)
        }
    }

    private func centerMetric(label: String, value: String, sub: String) -> some View {
        VStack(spacing: 2) {
            Text(label).font(.system(size: 10, weight: .bold)).foregroundStyle(.secondary)
            Text(value).font(.system(size: 20, weight: .heavy, design: .rounded)).monospacedDigit()
            Text(sub).font(.system(size: 10)).foregroundStyle(.secondary)
        }
    }

    private func glassButton(_ title: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(title)
                .font(.system(size: 12, weight: .semibold))
                .padding(.horizontal, 11)
                .padding(.vertical, 8)
                .background(Color.black.opacity(0.55), in: RoundedRectangle(cornerRadius: 10))
                .overlay(RoundedRectangle(cornerRadius: 10).stroke(.white.opacity(0.2), lineWidth: 1))
        }
        .buttonStyle(.plain)
    }

    private func legendDot(color: Color, label: String) -> some View {
        HStack(spacing: 4) {
            RoundedRectangle(cornerRadius: 2).fill(color).frame(width: 10, height: 3)
            Text(label)
        }
    }
}

struct ElevationProfileCanvas: View {
    let route: ParsedRoute?
    let riderDistM: Double
    let ghostDistM: Double
    let units: UnitSystem
    let onSeek: (Double) -> Void

    var body: some View {
        GeometryReader { geo in
            Canvas { ctx, size in
                guard let route = route, route.points.count >= 2, route.totalDistanceM > 0 else { return }
                let w = size.width
                let h = size.height
                let padTop: CGFloat = 10
                let padBottom: CGFloat = 14
                let plotH = h - padTop - padBottom
                let eleSpan = max(15, route.maxEle - route.minEle)

                let xOf: (Double) -> CGFloat = { CGFloat($0 / route.totalDistanceM) * w }
                let yOf: (Double) -> CGFloat = { padTop + plotH - CGFloat(($0 - route.minEle) / eleSpan) * plotH }

                let count = min(Int(w), 360)
                var samples: [TrackPoint] = []
                samples.reserveCapacity(count + 1)
                var idx = 0
                for s in 0...count {
                    let target = (Double(s) / Double(count)) * route.totalDistanceM
                    while idx < route.points.count - 1 && route.points[idx].dist < target { idx += 1 }
                    samples.append(route.points[idx])
                }

                var area = Path()
                area.move(to: CGPoint(x: 0, y: h - padBottom))
                for p in samples { area.addLine(to: CGPoint(x: xOf(p.dist), y: yOf(p.ele))) }
                area.addLine(to: CGPoint(x: w, y: h - padBottom))
                area.closeSubpath()

                ctx.fill(area, with: .color(Color(red: 0.22, green: 0.74, blue: 0.97).opacity(0.28)))

                let riderX = xOf(riderDistM)
                var doneCtx = ctx
                doneCtx.clip(to: Path(CGRect(x: 0, y: 0, width: riderX, height: h)))
                doneCtx.fill(area, with: .color(Color.orange.opacity(0.42)))

                if route.hasPower {
                    let maxP = max(250.0, Double(route.maxPower) * 0.9)
                    var powPath = Path()
                    for (i, p) in samples.enumerated() {
                        let pt = CGPoint(
                            x: xOf(p.dist),
                            y: padTop + plotH - CGFloat(min(maxP, p.power10s) / maxP) * plotH * 0.85
                        )
                        if i == 0 { powPath.move(to: pt) } else { powPath.addLine(to: pt) }
                    }
                    ctx.stroke(powPath, with: .color(.yellow.opacity(0.45)), lineWidth: 1.3)
                }

                var strokePath = Path()
                for (i, p) in samples.enumerated() {
                    let pt = CGPoint(x: xOf(p.dist), y: yOf(p.ele))
                    if i == 0 { strokePath.move(to: pt) } else { strokePath.addLine(to: pt) }
                }
                ctx.stroke(strokePath, with: .color(Color(red: 0.22, green: 0.74, blue: 0.97)), lineWidth: 2)

                let ghostX = xOf(ghostDistM)
                var gLine = Path()
                gLine.move(to: CGPoint(x: ghostX, y: padTop))
                gLine.addLine(to: CGPoint(x: ghostX, y: h - padBottom))
                ctx.stroke(gLine, with: .color(.purple.opacity(0.85)), style: StrokeStyle(lineWidth: 1.5, dash: [3, 3]))

                var rLine = Path()
                rLine.move(to: CGPoint(x: riderX, y: padTop - 3))
                rLine.addLine(to: CGPoint(x: riderX, y: h - padBottom))
                ctx.stroke(rLine, with: .color(.orange), lineWidth: 2)
            }
            .contentShape(Rectangle())
            .gesture(
                DragGesture(minimumDistance: 0)
                    .onChanged { val in
                        guard let route = route else { return }
                        let ratio = max(0, min(1, val.location.x / max(1, geo.size.width)))
                        onSeek(ratio * route.totalDistanceM)
                    }
            )
        }
    }
}

extension BLEScanFilter: Identifiable {
    var id: String { self == .trainer ? "trainer" : "hr" }
}

struct BluetoothPickerSheet: View {
    @ObservedObject var ble: BluetoothManager
    let filter: BLEScanFilter
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack {
                Text(filter == .trainer ? "Pair Smart Trainer (FTMS / Wahoo)" : "Pair Heart Rate Monitor (BLE)")
                    .font(.headline)
                Spacer()
                if ble.isScanning { ProgressView().scaleEffect(0.7) }
                Button("Rescan") {
                    ble.startScan(for: filter)
                }
                Button("Close") {
                    ble.stopScan()
                    dismiss()
                }
            }

            if let err = ble.lastError {
                HStack(alignment: .top, spacing: 8) {
                    Image(systemName: "exclamationmark.triangle.fill")
                        .foregroundStyle(.orange)
                    Text(err)
                        .font(.caption)
                        .foregroundStyle(.primary)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .padding(10)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Color.orange.opacity(0.15), in: RoundedRectangle(cornerRadius: 8))
            }

            if ble.discoveredDevices.isEmpty {
                VStack(spacing: 8) {
                    Text("Scanning nearby Bluetooth devices...")
                        .foregroundStyle(.secondary)
                    Text(filter == .trainer
                         ? "Make sure your Saris H3, Wahoo KICKR, or Zwift Hub is powered on and disconnected from other apps."
                         : "On Garmin Fenix, open Broadcast Heart Rate on the watch so it advertises BLE Heart Rate (0x180D).")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .multilineTextAlignment(.center)
                }
                .frame(maxWidth: .infinity, minHeight: 160)
            } else {
                ScrollView {
                    VStack(spacing: 8) {
                        ForEach(ble.discoveredDevices) { dev in
                            let isConnecting = ble.connectingDeviceID == dev.id
                            HStack(spacing: 12) {
                                VStack(alignment: .leading, spacing: 3) {
                                    HStack(spacing: 6) {
                                        Text(dev.name).font(.body.bold())
                                        if dev.hasAdvertisedService {
                                            Text(filter == .trainer ? "FTMS" : "HR Ready")
                                                .font(.system(size: 10, weight: .bold))
                                                .foregroundStyle(.black)
                                                .padding(.horizontal, 6)
                                                .padding(.vertical, 2)
                                                .background(Color.green, in: Capsule())
                                        }
                                    }
                                    Text("RSSI: \(dev.rssi) dBm")
                                        .font(.caption)
                                        .foregroundStyle(.secondary)
                                }
                                Spacer()
                                if isConnecting {
                                    HStack(spacing: 6) {
                                        ProgressView().scaleEffect(0.65)
                                        Text("Connecting...")
                                            .font(.caption)
                                            .foregroundStyle(.secondary)
                                    }
                                } else {
                                    Button("Connect") {
                                        if filter == .trainer {
                                            ble.connectTrainer(dev)
                                        } else {
                                            ble.connectHR(dev)
                                        }
                                    }
                                    .buttonStyle(.borderedProminent)
                                    .disabled(ble.connectingDeviceID != nil)
                                }
                            }
                            .padding(.horizontal, 12)
                            .padding(.vertical, 10)
                            .background(Color.white.opacity(0.06), in: RoundedRectangle(cornerRadius: 10))
                        }
                    }
                }
                .frame(minHeight: 180, maxHeight: 280)
            }
        }
        .padding(20)
        .frame(width: 480)
        .onAppear { ble.startScan(for: filter) }
        .onDisappear { ble.stopScan() }
        .onChange(of: ble.trainerConnected) { _, connected in
            if filter == .trainer && connected { dismiss() }
        }
        .onChange(of: ble.hrConnected) { _, connected in
            if filter == .heartRate && connected { dismiss() }
        }
    }
}

struct RouteLibrarySheet: View {
    @ObservedObject var engine: RideEngine
    @Environment(\.dismiss) private var dismiss
    @State private var search = ""
    @State private var renamingFilename: String? = nil
    @State private var renameDraft = ""

    private var filtered: [RouteSummary] {
        engine.summaries.filter {
            search.isEmpty ||
            $0.name.localizedCaseInsensitiveContains(search) ||
            $0.filename.localizedCaseInsensitiveContains(search)
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack {
                VStack(alignment: .leading) {
                    Text("Route Library").font(.title2.bold())
                    Text(engine.store.routesDir.path).font(.caption).foregroundStyle(.secondary)
                }
                Spacer()
                Button("+ Add GPX") { engine.importGpxViaPanel() }
                    .buttonStyle(.borderedProminent)
                Button("Close") { dismiss() }
            }

            TextField("Search saved routes...", text: $search)
                .textFieldStyle(.roundedBorder)

            ScrollView {
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 220), spacing: 12)], spacing: 12) {
                    ForEach(filtered) { r in
                        let active = engine.route?.filename == r.filename
                        let dist = CyclingPhysics.formatDistance(r.distanceM, units: engine.units)
                        let climb = CyclingPhysics.formatElevation(r.elevGainM, units: engine.units)
                        VStack(alignment: .leading, spacing: 8) {
                            HStack {
                                if renamingFilename == r.filename {
                                    TextField("Route Name", text: $renameDraft, onCommit: {
                                        engine.renameRoute(r, to: renameDraft)
                                        renamingFilename = nil
                                    })
                                    .textFieldStyle(.roundedBorder)
                                } else {
                                    VStack(alignment: .leading) {
                                        Text(r.name).font(.headline).lineLimit(1)
                                        Text(r.filename).font(.caption2).foregroundStyle(.secondary)
                                    }
                                }
                                Spacer()
                                if active {
                                    Text("ACTIVE")
                                        .font(.system(size: 9, weight: .bold))
                                        .padding(.horizontal, 6)
                                        .padding(.vertical, 2)
                                        .background(Color.orange.opacity(0.25), in: Capsule())
                                        .foregroundStyle(.orange)
                                }
                            }

                            HStack(spacing: 14) {
                                VStack(alignment: .leading) {
                                    Text("DIST").font(.system(size: 9)).foregroundStyle(.secondary)
                                    Text("\(dist.value) \(dist.unit)").font(.caption.bold())
                                }
                                VStack(alignment: .leading) {
                                    Text("CLIMB").font(.system(size: 9)).foregroundStyle(.secondary)
                                    Text("\(climb.value) \(climb.unit)").font(.caption.bold())
                                }
                                VStack(alignment: .leading) {
                                    Text("POWER").font(.system(size: 9)).foregroundStyle(.secondary)
                                    Text(r.hasPower ? "\(r.avgPower) W" : "SIM").font(.caption.bold())
                                }
                            }

                            HStack(spacing: 6) {
                                Button(active ? "Resume" : "Ride Route") {
                                    engine.loadRoute(r)
                                    dismiss()
                                }
                                .buttonStyle(.borderedProminent)
                                .frame(maxWidth: .infinity)

                                Button("Rename") {
                                    renamingFilename = r.filename
                                    renameDraft = r.name
                                }
                                Button("Delete", role: .destructive) {
                                    engine.deleteRoute(r)
                                }
                            }
                        }
                        .padding(12)
                        .background(Color.white.opacity(0.06), in: RoundedRectangle(cornerRadius: 12))
                        .overlay(
                            RoundedRectangle(cornerRadius: 12)
                                .stroke(active ? Color.orange : Color.white.opacity(0.15), lineWidth: 1)
                        )
                    }
                }
            }
            .frame(minHeight: 340)
        }
        .padding(20)
        .frame(width: 760, height: 520)
    }
}

struct SettingsSheet: View {
    @ObservedObject var engine: RideEngine
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("Ride Settings").font(.title3.bold())
            Picker("Units", selection: $engine.units) {
                ForEach(UnitSystem.allCases) { u in Text(u.label).tag(u) }
            }
            HStack {
                Text("FTP (Watts)")
                Spacer()
                TextField("FTP", value: $engine.ftp, format: .number)
                    .textFieldStyle(.roundedBorder)
                    .frame(width: 90)
            }
            HStack {
                Text("Rider + Bike Weight (kg)")
                Spacer()
                TextField("kg", value: $engine.totalMassKg, format: .number)
                    .textFieldStyle(.roundedBorder)
                    .frame(width: 90)
            }
            HStack {
                Spacer()
                Button("Done") { dismiss() }.buttonStyle(.borderedProminent)
            }
        }
        .padding(20)
        .frame(width: 380)
    }
}

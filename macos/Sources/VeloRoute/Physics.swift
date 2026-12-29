import Foundation
import SwiftUI

enum UnitSystem: String, CaseIterable, Identifiable {
    case imperial
    case metric

    var id: String { rawValue }
    var label: String {
        self == .imperial ? "Imperial (mph, mi, ft)" : "Metric (km/h, km, m)"
    }
}

struct PowerZoneInfo {
    let zone: Int
    let name: String
    let color: Color
}

enum CyclingPhysics {
    static let gravity = 9.80665
    static let airDensity = 1.225

    static func stepSpeed(
        speedMps: Double,
        powerWatts: Double,
        gradePct: Double,
        totalMassKg: Double = 84.0,
        cda: Double = 0.32,
        crr: Double = 0.004,
        dtSec: Double = 0.1
    ) -> Double {
        let grade = gradePct / 100.0
        let slopeAngle = atan(grade)

        let fGravity = totalMassKg * gravity * sin(slopeAngle)
        let fRolling = totalMassKg * gravity * cos(slopeAngle) * crr
        let fAero = 0.5 * airDensity * cda * speedMps * speedMps
        let fResist = fGravity + fRolling + fAero

        let effectivePower = max(0, powerWatts) * 0.97
        let vForForce = max(speedMps, 1.4)
        let fDrive = effectivePower > 0 ? effectivePower / vForForce : 0

        var accel = (fDrive - fResist) / totalMassKg
        if effectivePower <= 1 && speedMps < 1.0 && grade >= -0.005 {
            accel -= 1.2
        }

        let nextSpeed = speedMps + accel * dtSec
        return max(0, min(25.0, nextSpeed))
    }

    static func powerZone(watts: Double, ftp: Double) -> PowerZoneInfo {
        let pct = (watts / max(50, ftp)) * 100.0
        if pct < 55 { return PowerZoneInfo(zone: 1, name: "Recovery", color: Color(red: 0.58, green: 0.64, blue: 0.72)) }
        if pct < 76 { return PowerZoneInfo(zone: 2, name: "Endurance", color: Color(red: 0.22, green: 0.74, blue: 0.97)) }
        if pct < 91 { return PowerZoneInfo(zone: 3, name: "Tempo", color: Color(red: 0.13, green: 0.77, blue: 0.37)) }
        if pct < 106 { return PowerZoneInfo(zone: 4, name: "Threshold", color: Color(red: 0.98, green: 0.80, blue: 0.08)) }
        if pct < 121 { return PowerZoneInfo(zone: 5, name: "VO2 Max", color: Color(red: 0.98, green: 0.45, blue: 0.09)) }
        return PowerZoneInfo(zone: 6, name: "Anaerobic", color: Color(red: 0.94, green: 0.27, blue: 0.27))
    }

    static func gradeColor(_ gradePct: Double) -> Color {
        if gradePct >= 8 { return Color(red: 0.94, green: 0.27, blue: 0.27) }
        if gradePct >= 5 { return Color(red: 0.98, green: 0.45, blue: 0.09) }
        if gradePct >= 2 { return Color(red: 0.98, green: 0.80, blue: 0.08) }
        if gradePct <= -3 { return Color(red: 0.22, green: 0.74, blue: 0.97) }
        return Color(red: 0.29, green: 0.87, blue: 0.50)
    }

    static func formatDuration(_ totalSec: Double) -> String {
        let sec = max(0, Int(totalSec))
        let h = sec / 3600
        let m = (sec % 3600) / 60
        let s = sec % 60
        if h > 0 {
            return String(format: "%d:%02d:%02d", h, m, s)
        }
        return String(format: "%02d:%02d", m, s)
    }

    static func formatSpeed(_ mps: Double, units: UnitSystem) -> (value: String, unit: String) {
        if units == .metric {
            return (String(format: "%.1f", mps * 3.6), "km/h")
        }
        return (String(format: "%.1f", mps * 2.236936), "mph")
    }

    static func formatDistance(_ meters: Double, units: UnitSystem) -> (value: String, unit: String) {
        if units == .metric {
            return (String(format: "%.2f", meters / 1000.0), "km")
        }
        return (String(format: "%.2f", meters / 1609.344), "mi")
    }

    static func formatElevation(_ meters: Double, units: UnitSystem) -> (value: String, unit: String) {
        if units == .metric {
            return ("\(Int(meters.rounded()))", "m")
        }
        return ("\(Int((meters * 3.28084).rounded()))", "ft")
    }
}

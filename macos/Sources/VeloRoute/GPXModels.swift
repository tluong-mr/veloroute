import Foundation
import CoreLocation

struct TrackPoint {
    let lat: Double
    let lon: Double
    let rawEle: Double
    var ele: Double
    var dist: Double
    let elapsedSec: Double
    var grade: Double
    var bearing: Double
    var camBearing: Double
    let power: Double?
    var power3s: Double
    var power10s: Double
    var power30s: Double
    let hr: Double?
    let cad: Double?
}

struct RouteSample {
    let dist: Double
    let lat: Double
    let lon: Double
    let ele: Double
    let grade: Double
    let bearing: Double
    let camBearing: Double
    let elapsedSec: Double
    let power: Double
    let power3s: Double
    let power10s: Double
    let power30s: Double
    let hr: Double?
    let cad: Double?

    var coordinate: CLLocationCoordinate2D {
        CLLocationCoordinate2D(latitude: lat, longitude: lon)
    }
}

struct ParsedRoute {
    var name: String
    let filename: String
    let points: [TrackPoint]
    let totalDistanceM: Double
    let totalDurationSec: Double
    let minEle: Double
    let maxEle: Double
    let elevGainM: Double
    let maxGrade: Double
    let hasPower: Bool
    let avgPower: Int
    let maxPower: Int
    let coordinates: [CLLocationCoordinate2D]
    let sparkline: [Double]

    func sample(atDistance distM: Double) -> RouteSample {
        let n = points.count
        if distM <= 0 { return makeSample(points[0]) }
        if distM >= totalDistanceM { return makeSample(points[n - 1]) }

        var lo = 0
        var hi = n - 1
        while lo + 1 < hi {
            let mid = (lo + hi) >> 1
            if points[mid].dist <= distM { lo = mid } else { hi = mid }
        }
        let a = points[lo]
        let b = points[hi]
        let span = b.dist - a.dist
        let t = span > 0 ? (distM - a.dist) / span : 0

        return RouteSample(
            dist: distM,
            lat: a.lat + (b.lat - a.lat) * t,
            lon: a.lon + (b.lon - a.lon) * t,
            ele: a.ele + (b.ele - a.ele) * t,
            grade: a.grade + (b.grade - a.grade) * t,
            bearing: GPXParser.lerpAngle(a.bearing, b.bearing, t),
            camBearing: GPXParser.lerpAngle(a.camBearing, b.camBearing, t),
            elapsedSec: a.elapsedSec + (b.elapsedSec - a.elapsedSec) * t,
            power: (a.power ?? 0) + ((b.power ?? 0) - (a.power ?? 0)) * t,
            power3s: a.power3s + (b.power3s - a.power3s) * t,
            power10s: a.power10s + (b.power10s - a.power10s) * t,
            power30s: a.power30s + (b.power30s - a.power30s) * t,
            hr: (a.hr != nil && b.hr != nil) ? a.hr! + (b.hr! - a.hr!) * t : a.hr,
            cad: (a.cad != nil && b.cad != nil) ? a.cad! + (b.cad! - a.cad!) * t : a.cad
        )
    }

    func ghost(atElapsedSec sec: Double) -> RouteSample {
        let n = points.count
        if sec <= 0 { return makeSample(points[0]) }
        if sec >= totalDurationSec { return makeSample(points[n - 1]) }

        var lo = 0
        var hi = n - 1
        while lo + 1 < hi {
            let mid = (lo + hi) >> 1
            if points[mid].elapsedSec <= sec { lo = mid } else { hi = mid }
        }
        let a = points[lo]
        let b = points[hi]
        let span = b.elapsedSec - a.elapsedSec
        let t = span > 0 ? (sec - a.elapsedSec) / span : 0

        return RouteSample(
            dist: a.dist + (b.dist - a.dist) * t,
            lat: a.lat + (b.lat - a.lat) * t,
            lon: a.lon + (b.lon - a.lon) * t,
            ele: a.ele + (b.ele - a.ele) * t,
            grade: a.grade + (b.grade - a.grade) * t,
            bearing: GPXParser.lerpAngle(a.bearing, b.bearing, t),
            camBearing: GPXParser.lerpAngle(a.camBearing, b.camBearing, t),
            elapsedSec: sec,
            power: (a.power ?? 0) + ((b.power ?? 0) - (a.power ?? 0)) * t,
            power3s: a.power3s + (b.power3s - a.power3s) * t,
            power10s: a.power10s + (b.power10s - a.power10s) * t,
            power30s: a.power30s + (b.power30s - a.power30s) * t,
            hr: a.hr,
            cad: a.cad
        )
    }

    private func makeSample(_ p: TrackPoint) -> RouteSample {
        RouteSample(
            dist: p.dist, lat: p.lat, lon: p.lon, ele: p.ele, grade: p.grade,
            bearing: p.bearing, camBearing: p.camBearing, elapsedSec: p.elapsedSec,
            power: p.power ?? 0, power3s: p.power3s, power10s: p.power10s, power30s: p.power30s,
            hr: p.hr, cad: p.cad
        )
    }
}

struct RecordedSample {
    let lat: Double
    let lon: Double
    let ele: Double
    let timeIso: String
    let power: Double
    let hr: Double
    let cad: Double
}

struct RouteSummary: Identifiable, Hashable {
    var id: String { filename }
    let filename: String
    let url: URL
    var name: String
    let distanceM: Double
    let elevGainM: Double
    let durationSec: Double
    let maxGrade: Double
    let hasPower: Bool
    let avgPower: Int
    let updatedAt: Date
    let sparkline: [Double]
}

final class GPXParser: NSObject, XMLParserDelegate {
    private var inTrk = false
    private var inTrkpt = false
    private var currentElement = ""
    private var currentText = ""
    private var trkName: String?

    private var curLat = 0.0
    private var curLon = 0.0
    private var curEle = 0.0
    private var curTimeMs: Double?
    private var curPower: Double?
    private var curHr: Double?
    private var curCad: Double?
    private var startTimeMs: Double?

    private var rawPoints: [TrackPoint] = []
    private let isoFractional: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f
    }()
    private let isoBasic = ISO8601DateFormatter()

    static func parse(data: Data, filename: String) throws -> ParsedRoute {
        let parserObj = GPXParser()
        let xml = XMLParser(data: data)
        xml.delegate = parserObj
        guard xml.parse(), parserObj.rawPoints.count >= 2 else {
            throw NSError(domain: "VeloRoute", code: 1, userInfo: [
                NSLocalizedDescriptionKey: "Invalid GPX file or fewer than 2 trackpoints."
            ])
        }
        return parserObj.finalize(filename: filename)
    }

    func parser(
        _ parser: XMLParser,
        didStartElement elementName: String,
        namespaceURI: String?,
        qualifiedName qName: String?,
        attributes attributeDict: [String: String]
    ) {
        let local = elementName.components(separatedBy: ":").last?.lowercased() ?? elementName.lowercased()
        currentElement = local
        currentText = ""

        if local == "trk" {
            inTrk = true
        } else if local == "trkpt" {
            inTrkpt = true
            curLat = Double(attributeDict["lat"] ?? "") ?? 0
            curLon = Double(attributeDict["lon"] ?? "") ?? 0
            curEle = 0
            curTimeMs = nil
            curPower = nil
            curHr = nil
            curCad = nil
        }
    }

    func parser(_ parser: XMLParser, foundCharacters string: String) {
        currentText += string
    }

    func parser(
        _ parser: XMLParser,
        didEndElement elementName: String,
        namespaceURI: String?,
        qualifiedName qName: String?
    ) {
        let local = elementName.components(separatedBy: ":").last?.lowercased() ?? elementName.lowercased()
        let trimmed = currentText.trimmingCharacters(in: .whitespacesAndNewlines)

        if inTrk && !inTrkpt && local == "name" && trkName == nil && !trimmed.isEmpty {
            trkName = trimmed
        } else if inTrkpt {
            switch local {
            case "ele":
                curEle = Double(trimmed) ?? 0
            case "time":
                if let d = isoBasic.date(from: trimmed) ?? isoFractional.date(from: trimmed) {
                    let ms = d.timeIntervalSince1970 * 1000.0
                    curTimeMs = ms
                    if startTimeMs == nil { startTimeMs = ms }
                }
            case "power":
                curPower = Double(trimmed)
            case "hr":
                curHr = Double(trimmed)
            case "cad":
                curCad = Double(trimmed)
            case "trkpt":
                let elapsed: Double
                if let s = startTimeMs, let t = curTimeMs {
                    elapsed = max(0, (t - s) / 1000.0)
                } else {
                    elapsed = Double(rawPoints.count)
                }
                rawPoints.append(TrackPoint(
                    lat: curLat, lon: curLon, rawEle: curEle, ele: curEle, dist: 0,
                    elapsedSec: elapsed, grade: 0, bearing: 0, camBearing: 0,
                    power: curPower, power3s: 150, power10s: 150, power30s: 150,
                    hr: curHr, cad: curCad
                ))
                inTrkpt = false
            default:
                break
            }
        } else if local == "trk" {
            inTrk = false
        }
        currentText = ""
    }

    private func finalize(filename: String) -> ParsedRoute {
        var pts = rawPoints
        let n = pts.count

        // Cumulative distance
        var cumDist = 0.0
        for i in 0..<n {
            if i > 0 {
                cumDist += Self.haversineMeters(pts[i - 1].lat, pts[i - 1].lon, pts[i].lat, pts[i].lon)
            }
            pts[i].dist = cumDist
        }

        // 45m half-window elevation smoothing
        let halfWindow = 45.0
        var left = 0
        var right = 0
        var eleSum = 0.0
        for i in 0..<n {
            let d = pts[i].dist
            while right < n && pts[right].dist <= d + halfWindow {
                eleSum += pts[right].rawEle
                right += 1
            }
            while left < i && pts[left].dist < d - halfWindow {
                eleSum -= pts[left].rawEle
                left += 1
            }
            pts[i].ele = eleSum / Double(max(1, right - left))
        }

        // Grade & look-ahead camera bearing
        var gLeft = 0
        var gRight = 0
        var bAhead = 0
        for i in 0..<n {
            let d = pts[i].dist
            while gLeft < i && pts[gLeft].dist < d - 20 { gLeft += 1 }
            while gRight < n - 1 && pts[gRight].dist < d + 20 { gRight += 1 }
            let span = pts[gRight].dist - pts[gLeft].dist
            let grade = span > 5 ? ((pts[gRight].ele - pts[gLeft].ele) / span) * 100.0 : 0
            pts[i].grade = max(-15, min(20, grade))

            let nextIdx = min(n - 1, i + 1)
            let prevIdx = max(0, i - 1)
            pts[i].bearing = i < n - 1
                ? Self.bearing(pts[i].lat, pts[i].lon, pts[nextIdx].lat, pts[nextIdx].lon)
                : Self.bearing(pts[prevIdx].lat, pts[prevIdx].lon, pts[i].lat, pts[i].lon)

            while bAhead < n - 1 && pts[bAhead].dist < d + 80 { bAhead += 1 }
            pts[i].camBearing = bAhead > i
                ? Self.bearing(pts[i].lat, pts[i].lon, pts[bAhead].lat, pts[bAhead].lon)
                : pts[i].bearing
        }

        // Smooth power (3s, 10s, 30s)
        let hasPower = pts.contains { ($0.power ?? 0) > 0 }
        let windows: [(Double, WritableKeyPath<TrackPoint, Double>)] = [
            (3, \.power3s), (10, \.power10s), (30, \.power30s)
        ]
        for (sec, kp) in windows {
            var wStart = 0
            var sum = 0.0
            var cnt = 0
            for i in 0..<n {
                sum += pts[i].power ?? 0
                cnt += 1
                while wStart < i && pts[i].elapsedSec - pts[wStart].elapsedSec > sec {
                    sum -= pts[wStart].power ?? 0
                    cnt -= 1
                    wStart += 1
                }
                pts[i][keyPath: kp] = hasPower ? (sum / Double(max(1, cnt))).rounded() : 150
            }
        }

        var minEle = Double.infinity
        var maxEle = -Double.infinity
        var elevGain = 0.0
        var maxGrade = 0.0
        var pSum = 0.0
        var pCnt = 0
        var pMax = 0.0

        for i in 0..<n {
            let p = pts[i]
            if p.ele < minEle { minEle = p.ele }
            if p.ele > maxEle { maxEle = p.ele }
            if i > 0 && p.ele > pts[i - 1].ele { elevGain += p.ele - pts[i - 1].ele }
            if p.grade > maxGrade { maxGrade = p.grade }
            if let pw = p.power {
                pSum += pw
                pCnt += 1
                if pw > pMax { pMax = pw }
            }
        }

        // Decimated coordinates for MapKit polyline (~1000 pts)
        let step = max(1, n / 1000)
        var coords: [CLLocationCoordinate2D] = []
        coords.reserveCapacity(n / step + 2)
        var idx = 0
        while idx < n {
            coords.append(CLLocationCoordinate2D(latitude: pts[idx].lat, longitude: pts[idx].lon))
            idx += step
        }
        if let last = pts.last {
            coords.append(CLLocationCoordinate2D(latitude: last.lat, longitude: last.lon))
        }

        // 64-point sparkline
        var spark: [Double] = []
        let sparkCount = 64
        if cumDist > 0 {
            var sIdx = 0
            for s in 0..<sparkCount {
                let target = (Double(s) / Double(sparkCount - 1)) * cumDist
                while sIdx < n - 1 && pts[sIdx].dist < target { sIdx += 1 }
                spark.append(pts[sIdx].ele)
            }
        }

        let fallbackName = filename.replacingOccurrences(of: ".gpx", with: "", options: .caseInsensitive)
        return ParsedRoute(
            name: trkName ?? fallbackName,
            filename: filename,
            points: pts,
            totalDistanceM: cumDist,
            totalDurationSec: pts.last?.elapsedSec ?? 0,
            minEle: minEle.isFinite ? minEle : 0,
            maxEle: maxEle.isFinite ? maxEle : 0,
            elevGainM: elevGain,
            maxGrade: maxGrade,
            hasPower: hasPower,
            avgPower: pCnt > 0 ? Int((pSum / Double(pCnt)).rounded()) : 150,
            maxPower: Int(pMax.rounded()),
            coordinates: coords,
            sparkline: spark
        )
    }

    static func haversineMeters(_ lat1: Double, _ lon1: Double, _ lat2: Double, _ lon2: Double) -> Double {
        let R = 6371000.0
        let p1 = lat1 * .pi / 180.0
        let p2 = lat2 * .pi / 180.0
        let dp = (lat2 - lat1) * .pi / 180.0
        let dl = (lon2 - lon1) * .pi / 180.0
        let a = sin(dp / 2) * sin(dp / 2) + cos(p1) * cos(p2) * sin(dl / 2) * sin(dl / 2)
        return 2 * R * atan2(sqrt(a), sqrt(1 - a))
    }

    static func bearing(_ lat1: Double, _ lon1: Double, _ lat2: Double, _ lon2: Double) -> Double {
        let p1 = lat1 * .pi / 180.0
        let p2 = lat2 * .pi / 180.0
        let dl = (lon2 - lon1) * .pi / 180.0
        let y = sin(dl) * cos(p2)
        let x = cos(p1) * sin(p2) - sin(p1) * cos(p2) * cos(dl)
        return (atan2(y, x) * 180.0 / .pi + 360.0).truncatingRemainder(dividingBy: 360.0)
    }

    static func lerpAngle(_ a: Double, _ b: Double, _ t: Double) -> Double {
        var diff = (b - a + 540.0).truncatingRemainder(dividingBy: 360.0) - 180.0
        if diff < -180 { diff += 360 }
        return (a + diff * t + 360.0).truncatingRemainder(dividingBy: 360.0)
    }

    static func exportGpx(samples: [RecordedSample], routeName: String) -> String {
        let safe = routeName.replacingOccurrences(of: "&", with: "&amp;")
            .replacingOccurrences(of: "<", with: "&lt;")
            .replacingOccurrences(of: ">", with: "&gt;")
        let nowIso = ISO8601DateFormatter().string(from: Date())
        var lines: [String] = [
            "<?xml version=\"1.0\" encoding=\"UTF-8\"?>",
            "<gpx creator=\"VeloRoute Mac\" version=\"1.1\" xmlns=\"http://www.topografix.com/GPX/1/1\" xmlns:gpxtpx=\"http://www.garmin.com/xmlschemas/TrackPointExtension/v1\">",
            "  <metadata><time>\(nowIso)</time></metadata>",
            "  <trk>",
            "    <name>\(safe) (Indoor Virtual Ride)</name>",
            "    <type>VirtualRide</type>",
            "    <trkseg>"
        ]
        for s in samples {
            lines.append(String(format: "      <trkpt lat=\"%.7f\" lon=\"%.7f\">", s.lat, s.lon))
            lines.append(String(format: "        <ele>%.1f</ele>", s.ele))
            lines.append("        <time>\(s.timeIso)</time>")
            lines.append("        <extensions>")
            lines.append("          <power>\(Int(s.power.rounded()))</power>")
            lines.append("          <gpxtpx:TrackPointExtension>")
            if s.hr > 0 { lines.append("            <gpxtpx:hr>\(Int(s.hr.rounded()))</gpxtpx:hr>") }
            if s.cad >= 0 { lines.append("            <gpxtpx:cad>\(Int(s.cad.rounded()))</gpxtpx:cad>") }
            lines.append("          </gpxtpx:TrackPointExtension>")
            lines.append("        </extensions>")
            lines.append("      </trkpt>")
        }
        lines.append("    </trkseg>")
        lines.append("  </trk>")
        lines.append("</gpx>")
        return lines.joined(separator: "\n")
    }
}

final class RouteLibraryStore {
    let routesDir: URL

    init() {
        let fm = FileManager.default
        // Prefer project's public/routes if running from Cycling repo, else Application Support/VeloRoute/Routes
        let appSupport = fm.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("VeloRoute/Routes", isDirectory: true)
        let repoRoutes = URL(fileURLWithPath: NSHomeDirectory())
            .appendingPathComponent("Documents/Projects/Cycling/public/routes", isDirectory: true)

        if fm.fileExists(atPath: repoRoutes.path) {
            routesDir = repoRoutes
        } else {
            routesDir = appSupport
            try? fm.createDirectory(at: routesDir, withIntermediateDirectories: true)
            // Seed bundled Default.gpx if present in .app Resources
            if let bundled = Bundle.main.url(forResource: "Default", withExtension: "gpx") {
                let dest = routesDir.appendingPathComponent("Default.gpx")
                if !fm.fileExists(atPath: dest.path) {
                    try? fm.copyItem(at: bundled, to: dest)
                }
            }
        }
    }

    func listSummaries() -> [RouteSummary] {
        let fm = FileManager.default
        guard let urls = try? fm.contentsOfDirectory(
            at: routesDir,
            includingPropertiesForKeys: [.contentModificationDateKey],
            options: [.skipsHiddenFiles]
        ) else { return [] }

        var results: [RouteSummary] = []
        for url in urls where url.pathExtension.lowercased() == "gpx" {
            guard let data = try? Data(contentsOf: url),
                  let parsed = try? GPXParser.parse(data: data, filename: url.lastPathComponent) else { continue }
            let mod = (try? url.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate) ?? Date()
            results.append(RouteSummary(
                filename: url.lastPathComponent,
                url: url,
                name: parsed.name,
                distanceM: parsed.totalDistanceM,
                elevGainM: parsed.elevGainM,
                durationSec: parsed.totalDurationSec,
                maxGrade: parsed.maxGrade,
                hasPower: parsed.hasPower,
                avgPower: parsed.avgPower,
                updatedAt: mod,
                sparkline: parsed.sparkline
            ))
        }
        return results.sorted { $0.updatedAt > $1.updatedAt }
    }

    func importGpx(from sourceUrl: URL) throws -> URL {
        let dest = routesDir.appendingPathComponent(sourceUrl.lastPathComponent)
        let data = try Data(contentsOf: sourceUrl)
        try data.write(to: dest, options: .atomic)
        return dest
    }

    func renameRoute(at url: URL, newName: String) throws {
        var text = try String(contentsOf: url, encoding: .utf8)
        let safe = newName.replacingOccurrences(of: "&", with: "&amp;")
            .replacingOccurrences(of: "<", with: "&lt;")
            .replacingOccurrences(of: ">", with: "&gt;")
        let pattern = "(<trk>[\\s\\S]*?<name>)[^<]*(</name>)"
        if let regex = try? NSRegularExpression(pattern: pattern, options: [.caseInsensitive]),
           let match = regex.firstMatch(in: text, range: NSRange(text.startIndex..., in: text)) {
            let fullRange = Range(match.range, in: text)!
            let prefix = Range(match.range(at: 1), in: text)!
            let suffix = Range(match.range(at: 2), in: text)!
            text.replaceSubrange(fullRange, with: "\(text[prefix])\(safe)\(text[suffix])")
        } else if let trkRange = text.range(of: "<trk>", options: .caseInsensitive) {
            text.replaceSubrange(trkRange, with: "<trk>\n  <name>\(safe)</name>")
        }
        try text.write(to: url, atomically: true, encoding: .utf8)
    }

    func deleteRoute(at url: URL) throws {
        try FileManager.default.removeItem(at: url)
    }
}

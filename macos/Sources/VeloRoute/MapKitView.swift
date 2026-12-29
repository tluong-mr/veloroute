import SwiftUI
import MapKit

enum CameraMode: String, CaseIterable {
    case chase3d = "3D Chase"
    case follow2d = "2D Follow"
    case overview = "Overview"

    var next: CameraMode {
        switch self {
        case .chase3d: return .follow2d
        case .follow2d: return .overview
        case .overview: return .chase3d
        }
    }
}

final class RiderAnnotation: NSObject, MKAnnotation {
    let isGhost: Bool
    dynamic var coordinate: CLLocationCoordinate2D
    var title: String?

    init(coordinate: CLLocationCoordinate2D, isGhost: Bool) {
        self.coordinate = coordinate
        self.isGhost = isGhost
        self.title = isGhost ? "Ghost" : "You"
    }
}

final class TaggedPolyline: MKPolyline {
    var isProgress = false
}

struct MapKitView: NSViewRepresentable {
    let route: ParsedRoute?
    let riderSample: RouteSample?
    let ghostSample: RouteSample?
    let cameraMode: CameraMode
    let cameraRevision: Int

    func makeCoordinator() -> Coordinator {
        Coordinator()
    }

    func makeNSView(context: Context) -> MKMapView {
        let map = MKMapView(frame: .zero)
        map.mapType = .hybridFlyover
        map.showsCompass = false
        map.showsZoomControls = false
        map.showsScale = false
        map.showsPitchControl = false
        map.isPitchEnabled = true
        map.isRotateEnabled = true
        map.delegate = context.coordinator
        context.coordinator.mapView = map
        return map
    }

    func updateNSView(_ map: MKMapView, context: Context) {
        let coord = context.coordinator

        // Route changed -> rebuild route polyline & annotations
        if let route = route, coord.loadedRouteId != "\(route.filename):\(route.points.count)" {
            coord.loadedRouteId = "\(route.filename):\(route.points.count)"
            map.removeOverlays(map.overlays)
            map.removeAnnotations(map.annotations)

            let fullLine = TaggedPolyline(coordinates: route.coordinates, count: route.coordinates.count)
            fullLine.isProgress = false
            map.addOverlay(fullLine)
            coord.fullLine = fullLine
            coord.progressLine = nil

            let startCoord = route.coordinates.first ?? CLLocationCoordinate2D(latitude: 37.531, longitude: -122.3407)
            let ghostAnn = RiderAnnotation(coordinate: startCoord, isGhost: true)
            let riderAnn = RiderAnnotation(coordinate: startCoord, isGhost: false)
            map.addAnnotations([ghostAnn, riderAnn])
            coord.ghostAnnotation = ghostAnn
            coord.riderAnnotation = riderAnn

            if let first = route.points.first {
                coord.currentHeading = first.camBearing
                coord.applyCamera(
                    map: map,
                    center: startCoord,
                    heading: first.camBearing,
                    mode: cameraMode,
                    route: route,
                    animated: false
                )
            }
        }

        guard let route = route, let rider = riderSample else { return }

        let forceCam = coord.lastCameraMode != cameraMode || coord.lastCameraRevision != cameraRevision
        let riderMoved = forceCam || abs(rider.dist - coord.lastRiderDist) >= 0.4

        if riderMoved {
            coord.lastRiderDist = rider.dist
            coord.riderAnnotation?.coordinate = rider.coordinate
        }

        if let ghost = ghostSample, forceCam || abs(ghost.dist - coord.lastGhostDist) >= 0.8 {
            coord.lastGhostDist = ghost.dist
            coord.ghostAnnotation?.coordinate = ghost.coordinate
        }

        // Update completed progress polyline throttled to every ~1.5s
        let now = Date()
        if forceCam || (riderMoved && now.timeIntervalSince(coord.lastProgressUpdate) > 1.5) {
            coord.lastProgressUpdate = now
            coord.updateProgressOverlay(map: map, route: route, distM: rider.dist)
        }

        // Update camera only when moving or when camera mode / seek changed
        if forceCam || (riderMoved && cameraMode != .overview && now.timeIntervalSince(coord.lastCameraUpdate) > 0.25) {
            coord.lastCameraUpdate = now
            coord.lastCameraMode = cameraMode
            coord.lastCameraRevision = cameraRevision
            coord.currentHeading = forceCam
                ? rider.camBearing
                : GPXParser.lerpAngle(coord.currentHeading, rider.camBearing, 0.14)
            coord.applyCamera(
                map: map,
                center: rider.coordinate,
                heading: coord.currentHeading,
                mode: cameraMode,
                route: route,
                animated: !forceCam
            )
        }
    }

    final class Coordinator: NSObject, MKMapViewDelegate {
        weak var mapView: MKMapView?
        var loadedRouteId: String?
        var fullLine: TaggedPolyline?
        var progressLine: TaggedPolyline?
        var riderAnnotation: RiderAnnotation?
        var ghostAnnotation: RiderAnnotation?

        var currentHeading: Double = 0
        var lastRiderDist: Double = -1
        var lastGhostDist: Double = -1
        var lastCameraMode: CameraMode = .chase3d
        var lastCameraRevision: Int = -1
        var lastCameraUpdate: Date = .distantPast
        var lastProgressUpdate: Date = .distantPast

        func updateProgressOverlay(map: MKMapView, route: ParsedRoute, distM: Double) {
            if let old = progressLine {
                map.removeOverlay(old)
                progressLine = nil
            }
            guard distM > 5 else { return }
            let step = max(1, route.points.count / 600)
            var coords: [CLLocationCoordinate2D] = []
            var i = 0
            while i < route.points.count && route.points[i].dist <= distM {
                coords.append(CLLocationCoordinate2D(latitude: route.points[i].lat, longitude: route.points[i].lon))
                i += step
            }
            guard coords.count >= 2 else { return }
            let line = TaggedPolyline(coordinates: coords, count: coords.count)
            line.isProgress = true
            map.addOverlay(line)
            progressLine = line
        }

        func applyCamera(
            map: MKMapView,
            center: CLLocationCoordinate2D,
            heading: Double,
            mode: CameraMode,
            route: ParsedRoute,
            animated: Bool
        ) {
            if mode == .overview {
                if let poly = fullLine {
                    let padding = NSEdgeInsets(top: 110, left: 60, bottom: 150, right: 320)
                    map.setVisibleMapRect(poly.boundingMapRect, edgePadding: padding, animated: true)
                }
                return
            }

            // Look slightly ahead of rider in 3D Chase so rider sits nicely in lower-center
            let lookAhead = mode == .chase3d ? 0.00045 : 0.0
            let rad = heading * .pi / 180.0
            let target = CLLocationCoordinate2D(
                latitude: center.latitude + cos(rad) * lookAhead,
                longitude: center.longitude + (sin(rad) * lookAhead) / max(0.2, cos(center.latitude * .pi / 180.0))
            )

            let cam = MKMapCamera(
                lookingAtCenter: target,
                fromDistance: mode == .chase3d ? 240 : 700,
                pitch: mode == .chase3d ? 64 : 25,
                heading: heading
            )
            map.setCamera(cam, animated: animated)
        }

        func mapView(_ mapView: MKMapView, rendererFor overlay: MKOverlay) -> MKOverlayRenderer {
            if let poly = overlay as? TaggedPolyline {
                let r = MKPolylineRenderer(polyline: poly)
                if poly.isProgress {
                    r.strokeColor = NSColor(red: 0.98, green: 0.45, blue: 0.09, alpha: 0.95)
                    r.lineWidth = 6
                } else {
                    r.strokeColor = NSColor(red: 0.05, green: 0.65, blue: 0.91, alpha: 0.92)
                    r.lineWidth = 5
                }
                r.lineCap = .round
                r.lineJoin = .round
                return r
            }
            return MKOverlayRenderer(overlay: overlay)
        }

        func mapView(_ mapView: MKMapView, viewFor annotation: MKAnnotation) -> MKAnnotationView? {
            guard let ra = annotation as? RiderAnnotation else { return nil }
            let id = ra.isGhost ? "ghost-pin" : "rider-pin"
            let view = mapView.dequeueReusableAnnotationView(withIdentifier: id)
                ?? MKAnnotationView(annotation: annotation, reuseIdentifier: id)
            view.annotation = annotation
            view.canShowCallout = false

            let size: CGFloat = ra.isGhost ? 14 : 18
            let img = NSImage(size: NSSize(width: size, height: size), flipped: false) { rect in
                let inset = rect.insetBy(dx: 2, dy: 2)
                let path = NSBezierPath(ovalIn: inset)
                (ra.isGhost
                    ? NSColor(red: 0.75, green: 0.52, blue: 0.99, alpha: 0.95)
                    : NSColor(red: 0.98, green: 0.45, blue: 0.09, alpha: 1.0)).setFill()
                path.fill()
                NSColor.white.setStroke()
                path.lineWidth = 2.5
                path.stroke()
                return true
            }
            view.image = img
            return view
        }
    }
}

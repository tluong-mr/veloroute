// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "VeloRoute",
    platforms: [
        .macOS(.v14)
    ],
    products: [
        .executable(name: "VeloRoute", targets: ["VeloRoute"])
    ],
    targets: [
        .executableTarget(
            name: "VeloRoute",
            path: "Sources/VeloRoute"
        )
    ]
)

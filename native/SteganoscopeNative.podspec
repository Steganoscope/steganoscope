require "json"

package = JSON.parse(File.read(File.join(__dir__, "package.json")))

Pod::Spec.new do |s|
  s.name         = "SteganoscopeNative"
  s.version      = package["version"]
  s.summary      = package["description"]
  s.homepage     = "https://github.com/Steganoscope/steganoscope"
  s.license      = package["license"]
  s.authors      = "Steganoscope"
  s.platforms    = { :ios => min_ios_version_supported }
  s.source       = { :git => "https://github.com/Steganoscope/steganoscope.git", :tag => "#{s.version}" }

  s.source_files = [
    "ios/**/*.{h,m,mm}",
    "cpp/**/*.{hpp,cpp}",
    "core/{steganoscope,containers,stream,qr,chirp}.{hpp,cpp}",
    "vendor/monocypher/monocypher.{h,c}",
    "vendor/qrcodegen/qrcodegen.{hpp,cpp}",
  ]

  # The app keys, compiled in (scripts/keys.mjs): written now, and again before each build in case
  # APP_KEYS has changed since.
  system("node", File.join(__dir__, "scripts/keys.mjs"), exception: true)
  s.script_phase = {
    :name => "Write the app keys",
    :execution_position => :before_compile,
    :always_out_of_date => "1",
    :script => <<~SH,
      set -e
      . "$PODS_ROOT/../.xcode.env"
      if [ -f "$PODS_ROOT/../.xcode.env.local" ]; then . "$PODS_ROOT/../.xcode.env.local"; fi
      "$NODE_BINARY" "$PODS_TARGET_SRCROOT/scripts/keys.mjs"
    SH
  }

  load 'nitrogen/generated/ios/SteganoscopeNative+autolinking.rb'
  add_nitrogen_files(s)

  s.dependency 'React-jsi'
  s.dependency 'React-callinvoker'
  install_modules_dependencies(s)
end

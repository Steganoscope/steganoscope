Pod::Spec.new do |s|
  s.name             = 'SteganoscopeAudio'
  s.version          = '1.0.0'
  s.summary          = 'Shrinks sound for broadcasting and plays it piece by piece.'
  s.license          = 'MIT'
  s.author           = 'Steganoscope'
  s.homepage         = 'https://github.com/Steganoscope/steganoscope'
  s.platforms        = { :ios => '16.4' }
  s.swift_version    = '5.9'
  s.source           = { :git => 'https://github.com/Steganoscope/steganoscope.git' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files     = '**/*.swift'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
end

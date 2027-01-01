Pod::Spec.new do |s|
  s.name           = 'LlamaCluster'
  s.version        = '1.0.0'
  s.summary        = 'Lets an iPhone or iPad help a Thingkin phone cluster'
  s.license        = 'MIT'
  s.author         = 'Thingkin'
  s.homepage       = 'https://github.com/vladk-III/Claude-Grok-Bit'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { :path => '.' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'

  s.source_files        = '*.{h,mm,swift}'
  s.public_header_files = 'CrewbitWorker.h'
  s.vendored_frameworks = 'engine/ggml.xcframework'
  s.frameworks          = 'Metal', 'MetalKit', 'Accelerate', 'Foundation', 'UIKit'
  s.libraries           = 'c++'
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'CLANG_CXX_LANGUAGE_STANDARD' => 'c++17',
    'HEADER_SEARCH_PATHS' => '$(inherited) "${PODS_TARGET_SRCROOT}/engine/include"',
  }
end

Pod::Spec.new do |s|
  s.name           = 'ReadPicture'
  s.version        = '1.0.0'
  s.summary        = 'Reads the text in a picture, on the device'
  s.license        = 'MIT'
  s.author         = 'Thingkin'
  s.homepage       = 'https://github.com/vladk-III/Claude-Grok-Bit'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { :path => '.' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files   = '*.swift'
  s.frameworks     = 'Vision', 'ImageIO', 'PDFKit'
end

Pod::Spec.new do |s|
  s.name           = 'HomeWidgets'
  s.version        = '1.0.0'
  s.summary        = 'Shows the apps built in Crewbit on the home screen'
  s.license        = 'MIT'
  s.author         = 'Crewbit'
  s.homepage       = 'https://github.com/vladk-III/Claude-Grok-Bit'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { :path => '.' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files   = '*.swift'
  s.frameworks     = 'WidgetKit', 'UserNotifications'
end

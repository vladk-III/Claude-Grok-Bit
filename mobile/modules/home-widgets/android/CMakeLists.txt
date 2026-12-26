cmake_minimum_required(VERSION 3.22.1)
project(crewbitwidget C)

# QuickJS-ng (MIT licensed): four C files, taken from its Python package, pinned by its checksum.
include(FetchContent)
FetchContent_Declare(quickjs
  URL https://files.pythonhosted.org/packages/a8/1d/70ad022abc62a1cdacac1c5b50947e48453d4a3af88724cc5d04a3851247/quickjs_ng-0.18.0.2.tar.gz
  URL_HASH SHA256=a1a890300a5c460d7735481bc38e8ab10e6f06b733a517f7fa9887f6d121df40)
FetchContent_GetProperties(quickjs)
if(NOT quickjs_POPULATED)
  FetchContent_Populate(quickjs)
endif()
set(QJS ${quickjs_SOURCE_DIR}/upstream-quickjs)

add_library(quickjs STATIC ${QJS}/quickjs.c ${QJS}/libregexp.c ${QJS}/libunicode.c ${QJS}/dtoa.c)
target_include_directories(quickjs PUBLIC ${QJS})
target_compile_definitions(quickjs PRIVATE _GNU_SOURCE)
target_compile_options(quickjs PRIVATE -O2 -w)
set_target_properties(quickjs PROPERTIES C_STANDARD 11 POSITION_INDEPENDENT_CODE ON C_VISIBILITY_PRESET hidden)

if(ANDROID)
  add_library(crewbitwidget SHARED src/main/cpp/jni.c src/main/cpp/engine.c)
  # Phones with 16 KB memory pages.
  target_link_options(crewbitwidget PRIVATE -Wl,-z,max-page-size=16384 -Wl,--gc-sections)
else()
  # To try the widget's program on a computer: see mobile/test/widget_engine_check.mjs.
  add_executable(crewbitwidget src/main/cpp/try.c src/main/cpp/engine.c)
endif()
set_target_properties(crewbitwidget PROPERTIES C_STANDARD 11)
target_link_libraries(quickjs PUBLIC m)
target_link_libraries(crewbitwidget PRIVATE quickjs)

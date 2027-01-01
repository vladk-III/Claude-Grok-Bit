# Thingkin Helper: lends a computer's memory (and a Mac's GPU) to a Thingkin
# phone cluster. It is a llama.cpp RPC server built from exactly the same
# llama.cpp source as the Android app, so the two always speak the same protocol.
#
#   bash mobile/modules/llama-cluster/scripts/fetch-engine.sh   # once, from the repo root
#   cmake -S helper -B helper/build -DCMAKE_BUILD_TYPE=Release
#   cmake --build helper/build --config Release
cmake_minimum_required(VERSION 3.18)
project(crewbit_helper CXX C)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

set(CREWBIT_ENGINE "${CMAKE_CURRENT_SOURCE_DIR}/../mobile/modules/llama-cluster/android/src/main/cpp/llama.cpp"
    CACHE PATH "The llama.cpp source fetched by fetch-engine.sh")
if (NOT EXISTS "${CREWBIT_ENGINE}/ggml/CMakeLists.txt")
  message(FATAL_ERROR "The llama.cpp engine isn't fetched yet. From the repo root run: "
                      "bash mobile/modules/llama-cluster/scripts/fetch-engine.sh")
endif()

# One self-contained program: static ggml, the RPC backend, and the best local
# backend for the platform (Metal on Apple; CPU elsewhere).
set(BUILD_SHARED_LIBS OFF CACHE BOOL "" FORCE)
set(GGML_BACKEND_DL OFF CACHE BOOL "" FORCE)
set(GGML_RPC ON CACHE BOOL "" FORCE)
set(GGML_RPC_RDMA OFF CACHE BOOL "" FORCE)
set(GGML_OPENMP OFF CACHE BOOL "" FORCE)
set(GGML_BUILD_TESTS OFF CACHE BOOL "" FORCE)
set(GGML_BUILD_EXAMPLES OFF CACHE BOOL "" FORCE)
if (APPLE)
  set(GGML_METAL ON CACHE BOOL "" FORCE)
  set(GGML_METAL_EMBED_LIBRARY ON CACHE BOOL "" FORCE)
endif()
# CREWBIT_PORTABLE: run on any x86-64 PC from about 2013 on (AVX2), not just the build machine.
option(CREWBIT_PORTABLE "Build for typical CPUs rather than this one" ON)
if (CREWBIT_PORTABLE AND NOT APPLE)
  set(GGML_NATIVE OFF CACHE BOOL "" FORCE)
  if (CMAKE_SYSTEM_PROCESSOR MATCHES "x86_64|AMD64|amd64")
    set(GGML_AVX ON CACHE BOOL "" FORCE)
    set(GGML_AVX2 ON CACHE BOOL "" FORCE)
    set(GGML_FMA ON CACHE BOOL "" FORCE)
    set(GGML_F16C ON CACHE BOOL "" FORCE)
  endif()
endif()

# No separate runtimes to install: the Visual C++ runtime (Windows) and the
# C++ standard library (Linux) are linked in.
set(CMAKE_MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>")

if (MSVC)
  add_compile_options(/utf-8 /bigobj)
endif()
add_subdirectory("${CREWBIT_ENGINE}/ggml" ggml)

# llama.cpp itself, for running a model on this computer.
set(LLAMA_VERSION "crewbit")
configure_file("${CREWBIT_ENGINE}/src/llama-version.h.in" "${CMAKE_CURRENT_BINARY_DIR}/gen/llama-version.h" @ONLY)
file(GLOB LLAMA_SRC "${CREWBIT_ENGINE}/src/*.cpp" "${CREWBIT_ENGINE}/src/models/*.cpp")
add_library(llama STATIC ${LLAMA_SRC})
target_include_directories(llama PUBLIC "${CMAKE_CURRENT_BINARY_DIR}/gen" "${CREWBIT_ENGINE}/include" "${CREWBIT_ENGINE}/src")
target_link_libraries(llama PUBLIC ggml)

# Reading pictures (llama.cpp's mtmd library), without its video and command-line parts.
file(GLOB MTMD_SRC "${CREWBIT_ENGINE}/tools/mtmd/models/*.cpp")
foreach(f mtmd mtmd-audio mtmd-image mtmd-helper mtmd-helper-gen clip)
  list(APPEND MTMD_SRC "${CREWBIT_ENGINE}/tools/mtmd/${f}.cpp")
endforeach()
set(HASH "${CREWBIT_ENGINE}/vendor/hash")
set_source_files_properties("${HASH}/sha1/sha1.c" PROPERTIES LANGUAGE CXX)
add_library(mtmd STATIC ${MTMD_SRC} "${HASH}/hash.cpp" "${HASH}/xxhash/xxhash.c" "${HASH}/sha1/sha1.c" "${HASH}/sha256/sha256.c")
target_include_directories(mtmd PUBLIC "${CREWBIT_ENGINE}/tools/mtmd" PRIVATE "${CREWBIT_ENGINE}/vendor" "${HASH}")
target_link_libraries(mtmd PUBLIC llama ggml)

# The web server the Thingkin website talks to: one header (MIT), pinned.
set(HTTPLIB "${CMAKE_CURRENT_BINARY_DIR}/gen/httplib.h")
file(DOWNLOAD https://raw.githubusercontent.com/yhirose/cpp-httplib/v0.27.0/httplib.h "${HTTPLIB}"
     EXPECTED_HASH SHA256=046e77d1e11f9ddaed5e2caf09445534e9437cb4b42ae016558137460685246d TLS_VERIFY ON)

find_package(Threads REQUIRED)
add_executable(thingkin-helper src/main.cpp src/advertise.cpp src/awake.cpp src/engine.cpp src/finder.cpp src/host.cpp
                              src/net.cpp src/process.cpp src/sync.cpp)
target_include_directories(thingkin-helper PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}/../mobile/modules/llama-cluster/cluster"
                                                  "${CREWBIT_ENGINE}/ggml/include" "${CREWBIT_ENGINE}/vendor")
target_link_libraries(thingkin-helper PRIVATE mtmd llama ggml ggml-rpc Threads::Threads)
if (WIN32)
  target_link_libraries(thingkin-helper PRIVATE ws2_32 iphlpapi dnsapi)
  target_compile_definitions(thingkin-helper PRIVATE _WIN32_WINNT=0x0A00 NOMINMAX WIN32_LEAN_AND_MEAN)
elseif (APPLE)
  # dns_sd (Bonjour) is part of libSystem.
  target_link_libraries(thingkin-helper PRIVATE "-framework IOKit" "-framework CoreFoundation")
else()
  target_link_options(thingkin-helper PRIVATE -static-libstdc++ -static-libgcc)
endif()

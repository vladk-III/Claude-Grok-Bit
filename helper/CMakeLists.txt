# Crewbit Helper: lends a computer's memory (and a Mac's GPU) to a Crewbit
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

add_subdirectory("${CREWBIT_ENGINE}/ggml" ggml)

add_executable(crewbit-helper src/main.cpp src/advertise.cpp src/awake.cpp src/net.cpp)
target_include_directories(crewbit-helper PRIVATE "${CREWBIT_ENGINE}/ggml/include")
target_link_libraries(crewbit-helper PRIVATE ggml ggml-rpc)
if (WIN32)
  target_link_libraries(crewbit-helper PRIVATE ws2_32 iphlpapi dnsapi)
  target_compile_definitions(crewbit-helper PRIVATE _WIN32_WINNT=0x0A00 NOMINMAX WIN32_LEAN_AND_MEAN)
elseif (APPLE)
  # dns_sd (Bonjour) is part of libSystem.
  target_link_libraries(crewbit-helper PRIVATE "-framework IOKit" "-framework CoreFoundation")
else()
  target_link_options(crewbit-helper PRIVATE -static-libstdc++ -static-libgcc)
endif()

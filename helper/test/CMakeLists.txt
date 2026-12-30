# cluster-check: a stand-in for the main phone. Loads a model with every layer
# on one helper and generates a reply, to test helpers end to end.
cmake_minimum_required(VERSION 3.18)
project(cluster_check CXX C)
set(CMAKE_CXX_STANDARD 17)
set(ENGINE "${CMAKE_CURRENT_SOURCE_DIR}/../../mobile/modules/llama-cluster/android/src/main/cpp/llama.cpp"
    CACHE PATH "The llama.cpp source fetched by fetch-engine.sh")
set(BUILD_SHARED_LIBS OFF CACHE BOOL "" FORCE)
set(GGML_RPC ON CACHE BOOL "" FORCE)
set(GGML_RPC_RDMA OFF CACHE BOOL "" FORCE)
set(GGML_METAL OFF CACHE BOOL "" FORCE)
set(GGML_OPENMP OFF CACHE BOOL "" FORCE)
# CI builds this on one machine and runs it on another.
set(GGML_NATIVE OFF CACHE BOOL "" FORCE)
add_subdirectory("${ENGINE}/ggml" ggml)

set(LLAMA_VERSION "cluster-check")
configure_file("${ENGINE}/src/llama-version.h.in" "${CMAKE_CURRENT_BINARY_DIR}/gen/llama-version.h" @ONLY)
file(GLOB LLAMA_SRC "${ENGINE}/src/*.cpp" "${ENGINE}/src/models/*.cpp")
add_library(llama STATIC ${LLAMA_SRC})
target_include_directories(llama PUBLIC "${CMAKE_CURRENT_BINARY_DIR}/gen" "${ENGINE}/include" "${ENGINE}/src")
target_link_libraries(llama PUBLIC ggml)

add_executable(cluster-check main.cpp)
target_link_libraries(cluster-check llama ggml-rpc)

add_executable(placement-check placement.cpp)
target_include_directories(placement-check PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}/../../mobile/modules/llama-cluster/cluster")
target_link_libraries(placement-check ggml)

if (CMAKE_SYSTEM_NAME STREQUAL "Linux")
  add_executable(connection-check connection.cpp)
  target_link_libraries(connection-check llama ggml-rpc)
endif()

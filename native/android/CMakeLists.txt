project(SteganoscopeNative)
cmake_minimum_required(VERSION 3.9.0)

set(PACKAGE_NAME SteganoscopeNative)
set(CMAKE_CXX_STANDARD 20)

add_library(${PACKAGE_NAME} SHARED
  src/main/cpp/cpp-adapter.cpp
  ../cpp/HybridTransfer.cpp
  ../cpp/AppKeys.cpp
  ../core/steganoscope.cpp
  ../core/containers.cpp
  ../core/stream.cpp
  ../core/chirp.cpp
  ../core/qr.cpp
  ../vendor/monocypher/monocypher.c
  ../vendor/qrcodegen/qrcodegen.cpp
)

# The generated Nitro bindings
include(${CMAKE_SOURCE_DIR}/../nitrogen/generated/android/SteganoscopeNative+autolinking.cmake)

include_directories("src/main/cpp" "../cpp" "../core" "../vendor/monocypher" "../vendor/qrcodegen")

find_library(LOG_LIB log)
target_link_libraries(${PACKAGE_NAME} ${LOG_LIB} android)

# صدانویس — on-device LLM (llama.cpp) for Android: libsadanevis_llm.so + llama.cpp shared libs + CPU variants.
# Configured by ../build-llm.sh (NDK toolchain). LLAMA_SRC: llama.cpp checkout (tag in ../build-llm.sh).
cmake_minimum_required(VERSION 3.22)
project(sadanevis_llm C CXX)
set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

if(NOT LLAMA_SRC)
  message(FATAL_ERROR "set -DLLAMA_SRC=/path/to/llama.cpp")
endif()

# llama.cpp options (as in llama.cpp/examples/llama.android): shared libs, CPU backend variants loaded at runtime
# (armv8.0 / v8.2+dotprod / v8.2+dotprod+fp16 / v8.6+i8mm / v9 ...), the best one for the phone's CPU is picked by ggml.
set(BUILD_SHARED_LIBS ON CACHE BOOL "" FORCE)
set(GGML_NATIVE OFF CACHE BOOL "" FORCE)
set(GGML_BACKEND_DL ON CACHE BOOL "" FORCE)
set(GGML_CPU_ALL_VARIANTS ON CACHE BOOL "" FORCE)
set(GGML_LLAMAFILE OFF CACHE BOOL "" FORCE)
set(GGML_OPENMP OFF CACHE BOOL "" FORCE)
set(GGML_CPU_KLEIDIAI OFF CACHE BOOL "" FORCE)
set(LLAMA_BUILD_COMMON OFF CACHE BOOL "" FORCE)
set(LLAMA_BUILD_TESTS OFF CACHE BOOL "" FORCE)
set(LLAMA_BUILD_EXAMPLES OFF CACHE BOOL "" FORCE)
set(LLAMA_BUILD_TOOLS OFF CACHE BOOL "" FORCE)
set(LLAMA_BUILD_SERVER OFF CACHE BOOL "" FORCE)
set(LLAMA_BUILD_APP OFF CACHE BOOL "" FORCE)
set(LLAMA_CURL OFF CACHE BOOL "" FORCE)
set(LLAMA_OPENSSL OFF CACHE BOOL "" FORCE)
add_subdirectory(${LLAMA_SRC} llama-build)

add_library(sadanevis_llm SHARED llm_core.cpp llm_jni.cpp)
target_include_directories(sadanevis_llm PRIVATE ${LLAMA_SRC}/include ${LLAMA_SRC}/ggml/include ${LLAMA_SRC}/vendor)
target_link_libraries(sadanevis_llm PRIVATE llama ggml log)
target_link_options(sadanevis_llm PRIVATE -Wl,--gc-sections -Wl,-z,max-page-size=16384)

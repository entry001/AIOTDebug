cmake_minimum_required(VERSION 3.20)
project(media-engine LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

if(NOT FFMPEG_DIR)
  message(FATAL_ERROR "需要 -DFFMPEG_DIR 指向包含 include 和 lib 的 FFmpeg 目录")
endif()

add_executable(media-engine src/main.cpp)
target_include_directories(media-engine PRIVATE "${FFMPEG_DIR}/include")
target_link_directories(media-engine PRIVATE "${FFMPEG_DIR}/lib")
target_compile_definitions(media-engine PRIVATE _CRT_SECURE_NO_WARNINGS NOMINMAX WIN32_LEAN_AND_MEAN)
if(MSVC)
  # v141 在代码页 0 下即使加了 /utf-8 和 BOM，仍会误报 C4819，并把中文格式串里的 %s 看成不存在。运行结果是对的。
  target_compile_options(media-engine PRIVATE /utf-8 /W3 /wd4819 /wd4474)
endif()
target_link_libraries(media-engine PRIVATE avformat avcodec avutil ws2_32 bcrypt crypt32)

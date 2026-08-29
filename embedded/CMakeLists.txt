cmake_minimum_required(VERSION 3.20)

project(chax-embedded-prototype VERSION 0.1.0 LANGUAGES C)

set(CMAKE_C_STANDARD 99)
set(CMAKE_C_STANDARD_REQUIRED ON)
set(CMAKE_C_EXTENSIONS OFF)

enable_testing()

add_library(chax-embedded STATIC
  reference/c/chax_embedded.c
)
target_include_directories(chax-embedded PUBLIC reference/c)

if(MSVC)
  target_compile_options(chax-embedded PRIVATE /W4)
else()
  target_compile_options(chax-embedded PRIVATE -Wall -Wextra -Wpedantic)
endif()

add_executable(chax-embedded-c-test
  tests/chax_embedded_test.c
)
target_link_libraries(chax-embedded-c-test PRIVATE chax-embedded)

if(MSVC)
  target_compile_options(chax-embedded-c-test PRIVATE /W4)
else()
  target_compile_options(chax-embedded-c-test PRIVATE -Wall -Wextra -Wpedantic)
endif()

add_test(NAME chax-embedded-c COMMAND chax-embedded-c-test)

find_program(CHAX_NODE_EXECUTABLE NAMES node node.exe)
if(CHAX_NODE_EXECUTABLE)
  add_test(
    NAME chax-embedded-browser-core
    COMMAND ${CHAX_NODE_EXECUTABLE} ${CMAKE_CURRENT_SOURCE_DIR}/tests/embedded_core_test.js
  )
else()
  message(STATUS "Node.js not found; browser-core test disabled")
endif()

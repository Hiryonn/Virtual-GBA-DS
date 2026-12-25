#!/usr/bin/env bash
# Recompile les deux moteurs de moteurs/ depuis leurs sources (Linux ou Mac, avec git, cmake et make) :
#   bash outils/compiler-moteurs.sh <dossier de travail>
# Emscripten 4.0.18 doit être actif : https://emscripten.org/docs/getting_started/downloads.html
set -euo pipefail
MGBA=0756cfb071bf1031b60777cfa02efa360a015c32
MELONDS=4081e8358e66f1ea11879560be6b813dfeaab75a
ici=$(cd "$(dirname "$0")/.." && pwd)
mkdir -p "$1"
cd "$1"

prendre() { # nom, adresse, version
  [ -d "$1" ] || git init -q "$1"
  git -C "$1" fetch -q --depth 1 "$2" "$3"
  git -C "$1" checkout -q "$3"
}
prendre mgba https://github.com/libretro/mgba "$MGBA"
prendre melonds https://github.com/libretro/melonds "$MELONDS"
# Cartouche de 512 Mo lue sans copie : deux exemplaires ne tiennent pas dans la mémoire d'un module WebAssembly
git -C melonds checkout -q -- src
git -C melonds apply "$ici/outils/melonds-cartouche-en-place.patch"
# Attentes de la console sautées, et images non dessinées en accéléré (melonds_frameskip)
git -C melonds apply "$ici/outils/melonds-acceleration.patch"

# Un seul fil d'exécution : la WebView d'Android n'a pas de mémoire partagée
lier() { # archive, nom du fichier, nom de la fonction, mémoire de départ, options
  local fonctions='["_retro_api_version","_retro_init","_retro_deinit","_retro_set_environment","_retro_set_video_refresh","_retro_set_audio_sample","_retro_set_audio_sample_batch","_retro_set_input_poll","_retro_set_input_state","_retro_get_system_info","_retro_get_system_av_info","_retro_load_game","_retro_unload_game","_retro_run","_retro_reset","_retro_serialize_size","_retro_serialize","_retro_unserialize","_retro_cheat_reset","_retro_cheat_set","_retro_get_memory_data","_retro_get_memory_size","_malloc","_free"'"${6:-}"']'
  local outils='["addFunction","HEAPU8","HEAPU16","HEAPU32","HEAP16","HEAP32","HEAPF32","HEAPF64","UTF8ToString","stringToUTF8","lengthBytesUTF8","FS"]'
  em++ "$1" ${5:-} -O3 -sMODULARIZE -sEXPORT_NAME="$3" -sENVIRONMENT=web,worker,node -sALLOW_MEMORY_GROWTH \
    -sINITIAL_MEMORY="$4" -sMAXIMUM_MEMORY=1073741824 -sSTACK_SIZE=4194304 -sALLOW_TABLE_GROWTH \
    -sEXPORTED_FUNCTIONS="$fonctions" -sEXPORTED_RUNTIME_METHODS="$outils" -sFORCE_FILESYSTEM -sINVOKE_RUN=0 \
    -o "$ici/moteurs/$2.js"
}

emcmake cmake -S mgba -B mgba-wasm -DCMAKE_BUILD_TYPE=Release -DBUILD_LIBRETRO=ON -DLIBRETRO_STATIC=ON \
  -DBUILD_QT=OFF -DBUILD_SDL=OFF -DBUILD_GL=OFF -DBUILD_GLES2=OFF -DBUILD_GLES3=OFF -DENABLE_SCRIPTING=OFF -DUSE_FFMPEG=OFF
cmake --build mgba-wasm --target mgba_libretro -j4
cp mgba-wasm/mgba_libretro.bc mgba.a # une archive, malgré son nom
lier mgba.a mgba MoteurMGBA 67108864 -sUSE_ZLIB=1

make -C melonds -j4 platform=emscripten HAVE_WIFI=0 HAVE_THREADS=0 STATIC_LINKING=0 CC=emcc CXX=em++ LD=emar \
  fpic= SHARED=rcs INCLUDES= LINKOUT= LIBS= LDFLAGS= TARGET=melonds.a
lier melonds/melonds.a melonds MoteurMelonDS 134217728 "" ',"_melonds_frameskip"'

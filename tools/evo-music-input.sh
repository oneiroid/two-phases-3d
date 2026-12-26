#!/bin/sh
# Makes what the computer plays available to the browser as an audio input called "Evo music", until Ctrl+C.
# Chrome does not list the monitors of outputs, so they need this detour. It copies the sound of the default output, follows it when the
# default changes, plays nothing itself and changes no setting. PipeWire's own pw-loopback does the work.
echo 'The input "Evo music" is on. In Evo: music, input. Ctrl+C removes it.'
exec pw-loopback -n evo-music --capture-props='{ stream.capture.sink=true }' \
  --playback-props='{ media.class=Audio/Source node.name=evo-music node.description="Evo music" priority.session=1 }'

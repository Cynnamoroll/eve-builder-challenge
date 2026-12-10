# Morning Tide

These programs render the original 78-second **reference arrangement**, not the partner performance heard in the released video. The transition excerpt is 0:40–1:12 of that reference without edits. The whistle, plucked backing and concertina follow the approved arrangement. No borrowed samples or narration in this reference.

The released film uses the supplied stereo master `morning tide-ver2wav.wav` (SHA-256 `ca8e956034798c8e6c029d7486b726d7693bbd9189a44538c22aa801e04b59cd`). It starts at picture zero. Only the first 78.000 seconds of the 78.400-second WAV are used; no gain change, tempo adjustment or reference-score overlay. The web film includes this audio already; the original session and WAV are not required to run the game.

Render from a clean folder with this source directory with Python 3: `python3 -B /path/to/scripts/film/morning-tide/picture_score.py`. Then master using `ffmpeg -i morning-tide-picture.wav -af "pan=stereo|c0=c0|c1=c0,loudnorm=I=-16:TP=-1.6:LRA=11,aresample=48000" -c:a pcm_s24le morning-tide-master.wav`. Both channels carry the same mix. Sample rate 48 kHz; duration 78.000 s; integrated loudness -15.8 LUFS; true peak -5.9 dBTP. Meter checks do not establish a human listening review of the full score.

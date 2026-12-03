FROM ghcr.io/ffmpeg-builds/ffmpeg-builds/base-win64:latest AS base-layer
ENV TARGET=win64 VARIANT=lgpl-shared REPO=ffmpeg-builds/ffmpeg-builds ADDINS_STR=9.0 FFVER=900
COPY --link util/run_stage.sh /usr/bin/run_stage
FROM base-layer AS stage-layer
RUN wineboot --init && while pgrep -x wineserver >/dev/null; do sleep 1; done
FROM stage-layer AS mingw
ENV SELF="scripts.d/10-mingw.sh" STAGENAME="10-mingw"
RUN --mount=src=scripts.d/10-mingw.sh,dst=/stage.sh --mount=src=.cache/downloads/10-mingw_59ef2b7d3bc46ede32aee74bd14dc9b1cb8e5fa8bf0a839edb8e7d9f8d2dd69b.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
FROM stage-layer AS mingw-std-threads
ENV SELF="scripts.d/10-mingw-std-threads.sh" STAGENAME="10-mingw-std-threads"
RUN --mount=src=scripts.d/10-mingw-std-threads.sh,dst=/stage.sh --mount=src=.cache/downloads/10-mingw-std-threads_f6fe5dc5a067e90cd8b37a748b33962ac2eb09f3b486b287265803070dbf02d2.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
FROM stage-layer AS base
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/15-base.sh" STAGENAME="15-base"
FROM stage-layer AS amf
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/50-amf.sh" STAGENAME="50-amf"
RUN --mount=src=scripts.d/50-amf.sh,dst=/stage.sh --mount=src=.cache/downloads/50-amf_0a3d21afc1753f7c9484a2ede293000bc3129fbdd3dcd942ebe98ff7c59c9fed.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
FROM stage-layer AS brotli
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/45-brotli.sh" STAGENAME="45-brotli"
RUN --mount=src=scripts.d/45-brotli.sh,dst=/stage.sh --mount=src=.cache/downloads/45-brotli_ee849c3a347ddacd6612050bb8f0c6e462227eb8d491efe76f28213db0d084b7.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
FROM stage-layer AS chromaprint
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/50-chromaprint.sh" STAGENAME="50-chromaprint"
RUN --mount=src=scripts.d/50-chromaprint.sh,dst=/stage.sh --mount=src=.cache/downloads/50-chromaprint_79d7c7c976ae5fe8caf2f98804282f4517c7e7366a05287d4a46893593abe42e.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
FROM stage-layer AS dav1d
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/50-dav1d.sh" STAGENAME="50-dav1d"
RUN --mount=src=scripts.d/50-dav1d.sh,dst=/stage.sh --mount=src=.cache/downloads/50-dav1d_7ffa7ae20ca42b5edc47c2380ad699ab0445d386946c41be05b9d7a4e3f1be54.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
FROM stage-layer AS ffnvcodec
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/50-ffnvcodec.sh" STAGENAME="50-ffnvcodec"
RUN --mount=src=scripts.d/50-ffnvcodec.sh,dst=/stage.sh --mount=src=.cache/downloads/50-ffnvcodec_cb0ed43b23374c3bfc7beedfb32a54f07d7c9e226849ff5b3fe68525c052dbb1.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
FROM stage-layer AS fribidi
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/25-fribidi.sh" STAGENAME="25-fribidi"
RUN --mount=src=scripts.d/25-fribidi.sh,dst=/stage.sh --mount=src=.cache/downloads/25-fribidi_924a7ec7a3bcaf1ffc119726881b5184b9d1b863d6527c9eb8f8f4974c72de11.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
FROM stage-layer AS gme
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/50-gme.sh" STAGENAME="50-gme"
RUN --mount=src=scripts.d/50-gme.sh,dst=/stage.sh --mount=src=.cache/downloads/50-gme_48ac90ef353516d12b8a47213782914821c429dd9f82099d79df79a82ed8c246.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
FROM stage-layer AS gmp
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/25-gmp.sh" STAGENAME="25-gmp"
RUN --mount=src=scripts.d/25-gmp.sh,dst=/stage.sh --mount=src=.cache/downloads/25-gmp_1d5cbab57e558f8c8a2f54ae3db944036f2ee527e62f98267dcce76d44ab6db8.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
FROM stage-layer AS kvazaar
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/50-kvazaar.sh" STAGENAME="50-kvazaar"
RUN --mount=src=scripts.d/50-kvazaar.sh,dst=/stage.sh --mount=src=.cache/downloads/50-kvazaar_4b26b5f3277dec582c0f0e6d11464b280679f2cea6312fa58958af0c55c7eedd.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
FROM stage-layer AS lcevcdec
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/50-lcevcdec.sh" STAGENAME="50-lcevcdec"
RUN --mount=src=scripts.d/50-lcevcdec.sh,dst=/stage.sh --mount=src=.cache/downloads/50-lcevcdec_5effbd3dfde9c8a34161fe63f3d2719f719f753d673214bab0af28a82717f400.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
FROM stage-layer AS lcms2
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/45-lcms2.sh" STAGENAME="45-lcms2"
RUN --mount=src=scripts.d/45-lcms2.sh,dst=/stage.sh --mount=src=.cache/downloads/45-lcms2_d5ecbf96e7f54f3bf612b93fe91ea030d86f0872ef0eaed074e66b458e92931d.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
FROM stage-layer AS libffi
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/45-libffi.sh" STAGENAME="45-libffi"
RUN --mount=src=scripts.d/45-libffi.sh,dst=/stage.sh --mount=src=.cache/downloads/45-libffi_dd6877169ecc40ae3296aef2c3c6b76adb170b356351d13126a5fff71fe6c5be.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
FROM stage-layer AS libiconv
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/20-libiconv.sh" STAGENAME="20-libiconv"
RUN --mount=src=scripts.d/20-libiconv.sh,dst=/stage.sh --mount=src=.cache/downloads/20-libiconv_403321f6141d08f8b68d604364bfd75ca1faaf5df7c8f3e9eade1f7c33021d66.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
FROM stage-layer AS libogg
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/25-libogg.sh" STAGENAME="25-libogg"
RUN --mount=src=scripts.d/25-libogg.sh,dst=/stage.sh --mount=src=.cache/downloads/25-libogg_bdea5ee518d129340be457dcc11c2cef63053ac3c827e71311caff1dd3c43339.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
FROM stage-layer AS libopus
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/50-libopus.sh" STAGENAME="50-libopus"
RUN --mount=src=scripts.d/50-libopus.sh,dst=/stage.sh --mount=src=.cache/downloads/50-libopus_9ee57fc0404b5eae613d212b173865a697da171de9c2dd1ea41db5fc26cc9399.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
FROM stage-layer AS librist
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/50-librist/40-mbedtls.sh" STAGENAME="40-mbedtls"
RUN --mount=src=scripts.d/50-librist/40-mbedtls.sh,dst=/stage.sh --mount=src=.cache/downloads/40-mbedtls_82469976d7658ed31db477842607bd4036948e91b6b555b6cc497a042e487877.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
ENV SELF="scripts.d/50-librist/50-librist.sh" STAGENAME="50-librist"
RUN --mount=src=scripts.d/50-librist/50-librist.sh,dst=/stage.sh --mount=src=.cache/downloads/50-librist_ee7a7c65a88bd5d13769d9c7f2903ee5faba358eb233b3bd469ed8d731add4f8.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
FROM stage-layer AS libsamplerate
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/45-libsamplerate.sh" STAGENAME="45-libsamplerate"
RUN --mount=src=scripts.d/45-libsamplerate.sh,dst=/stage.sh --mount=src=.cache/downloads/45-libsamplerate_0810498d6a2fa7146ea7d224b33501c0e4ea37740e12902f1ffa9ab432f4213c.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
FROM stage-layer AS libudfread
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/45-libudfread.sh" STAGENAME="45-libudfread"
RUN --mount=src=scripts.d/45-libudfread.sh,dst=/stage.sh --mount=src=.cache/downloads/45-libudfread_fd3762aa44b177492e9294237da9af64f7c2a22b97658e6e2a5395d1ae3a13c0.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
FROM stage-layer AS libunibreak
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/45-libunibreak.sh" STAGENAME="45-libunibreak"
RUN --mount=src=scripts.d/45-libunibreak.sh,dst=/stage.sh --mount=src=.cache/downloads/45-libunibreak_9840c7d2fbb383ebf040f4f344a24f8885f914fb5a297e6b639c62a4a4114442.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
FROM stage-layer AS libvpx
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/50-libvpx.sh" STAGENAME="50-libvpx"
RUN --mount=src=scripts.d/50-libvpx.sh,dst=/stage.sh --mount=src=.cache/downloads/50-libvpx_d15d0ce16e430fee3b9fa7a3f180a47e4b2e63a62f28fb34fb796ff723863930.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
FROM stage-layer AS libwebp
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/50-libwebp.sh" STAGENAME="50-libwebp"
RUN --mount=src=scripts.d/50-libwebp.sh,dst=/stage.sh --mount=src=.cache/downloads/50-libwebp_c9a1c295bca1b9cb993ec0c0ae8ef946f0f9c6ef0c334502f63f329b9a586cc1.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
FROM stage-layer AS libzmq
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/50-libzmq.sh" STAGENAME="50-libzmq"
RUN --mount=src=scripts.d/50-libzmq.sh,dst=/stage.sh --mount=src=.cache/downloads/50-libzmq_e68f6ea67cc2e84e0b320f3a4b5538dc90d97142264dc310dd8bbcb5f989d9e2.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
FROM stage-layer AS lilv
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/50-lilv/96-lv2.sh" STAGENAME="96-lv2"
RUN --mount=src=scripts.d/50-lilv/96-lv2.sh,dst=/stage.sh --mount=src=.cache/downloads/96-lv2_1833e554a5a1760aa41062569225bbb9856f09f3c23d37301074d82a17b0624e.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
ENV SELF="scripts.d/50-lilv/96-serd.sh" STAGENAME="96-serd"
RUN --mount=src=scripts.d/50-lilv/96-serd.sh,dst=/stage.sh --mount=src=.cache/downloads/96-serd_85b62adf2841ea334e53cfaa67c987132eccf786c439583d021b39de09bb3f70.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
ENV SELF="scripts.d/50-lilv/96-zix.sh" STAGENAME="96-zix"
RUN --mount=src=scripts.d/50-lilv/96-zix.sh,dst=/stage.sh --mount=src=.cache/downloads/96-zix_21e780c9ab8c0f8067c36bb53b76fcabc2dd828153b3f1ab082ed44281f62d13.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
ENV SELF="scripts.d/50-lilv/97-sord.sh" STAGENAME="97-sord"
RUN --mount=src=scripts.d/50-lilv/97-sord.sh,dst=/stage.sh --mount=src=.cache/downloads/97-sord_6ef433b3c59e64a645002e31f929dfec02cbd979f0d70b5373173e1ca217125d.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
ENV SELF="scripts.d/50-lilv/98-sratom.sh" STAGENAME="98-sratom"
RUN --mount=src=scripts.d/50-lilv/98-sratom.sh,dst=/stage.sh --mount=src=.cache/downloads/98-sratom_a7e01a157b247bfecbce4a5c63016fa503ddd5703ffc208af3f81805a7d30535.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
ENV SELF="scripts.d/50-lilv/99-lilv.sh" STAGENAME="99-lilv"
RUN --mount=src=scripts.d/50-lilv/99-lilv.sh,dst=/stage.sh --mount=src=.cache/downloads/99-lilv_0543a3c15e7971c2371260e51aad5ead6ffbc7a539de39540a906ebf944d829d.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
FROM stage-layer AS onevpl
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/50-onevpl.sh" STAGENAME="50-onevpl"
RUN --mount=src=scripts.d/50-onevpl.sh,dst=/stage.sh --mount=src=.cache/downloads/50-onevpl_d2340b2351e126f6afa5d4f9357313ad40d6a34072f983e5fb61a1c2c2cc9926.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
FROM stage-layer AS openal
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/50-openal.sh" STAGENAME="50-openal"
RUN --mount=src=scripts.d/50-openal.sh,dst=/stage.sh --mount=src=.cache/downloads/50-openal_d0ee74236cdc86a1482a7b06a022390abd20fe848b6e03ba1fad17c90471ded0.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
FROM stage-layer AS openapv
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/50-openapv.sh" STAGENAME="50-openapv"
RUN --mount=src=scripts.d/50-openapv.sh,dst=/stage.sh --mount=src=.cache/downloads/50-openapv_4ea0b15bda68ed7422640bd3558d7d79b4152a134e32ea2462c64514a16615f3.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
FROM stage-layer AS opencl
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/45-opencl.sh" STAGENAME="45-opencl"
RUN --mount=src=scripts.d/45-opencl.sh,dst=/stage.sh --mount=src=.cache/downloads/45-opencl_703faf883e8d4622bb1b941c34761053b8240d9e546757a8a0ee56fe32f70ce3.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
FROM stage-layer AS opencore-amr
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/50-opencore-amr.sh" STAGENAME="50-opencore-amr"
RUN --mount=src=scripts.d/50-opencore-amr.sh,dst=/stage.sh --mount=src=.cache/downloads/50-opencore-amr_5d7ec3b8ffdd0f32309a659256916e3286724f08acf0f625a4b4f1f9c17ebf7c.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
FROM stage-layer AS openh264
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/50-openh264.sh" STAGENAME="50-openh264"
RUN --mount=src=scripts.d/50-openh264.sh,dst=/stage.sh --mount=src=.cache/downloads/50-openh264_a190744ec7bc191b9c0665346cb53732657397a33da8e7f6399d135ad681dc9d.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
FROM stage-layer AS openjpeg
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/50-openjpeg.sh" STAGENAME="50-openjpeg"
RUN --mount=src=scripts.d/50-openjpeg.sh,dst=/stage.sh --mount=src=.cache/downloads/50-openjpeg_b35ab3ef10d52ce49eb8146e05af61e7560bf3b18aa2dd750cb5b083079caac4.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
FROM stage-layer AS pcre2
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/45-pcre2.sh" STAGENAME="45-pcre2"
RUN --mount=src=scripts.d/45-pcre2.sh,dst=/stage.sh --mount=src=.cache/downloads/45-pcre2_98ce5f9abc7a533de38bc41ea9041b3f40b043b8652e392c1a2153ee7f9fa331.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
FROM stage-layer AS pixman
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/45-pixman.sh" STAGENAME="45-pixman"
RUN --mount=src=scripts.d/45-pixman.sh,dst=/stage.sh --mount=src=.cache/downloads/45-pixman_a4f16920307ea3cbc2959ae98ff36d8ca366b4d3b9ab8baf8ab4d7ba97348019.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
FROM stage-layer AS rav1e
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/50-rav1e.sh" STAGENAME="50-rav1e"
RUN --mount=src=scripts.d/50-rav1e.sh,dst=/stage.sh --mount=src=.cache/downloads/50-rav1e_b2d3a4caec12576416c156eb16b4f83433caf3dc3a8270ed0bfe4fb74098dd54.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
FROM stage-layer AS schannel
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/50-schannel.sh" STAGENAME="50-schannel"
FROM stage-layer AS snappy
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/50-snappy.sh" STAGENAME="50-snappy"
RUN --mount=src=scripts.d/50-snappy.sh,dst=/stage.sh --mount=src=.cache/downloads/50-snappy_321fc33fe352fb12cdc2e61068884fd17af73bdbdf1592ca3f509a9fbe7dc318.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
FROM stage-layer AS soxr
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/50-soxr.sh" STAGENAME="50-soxr"
RUN --mount=src=scripts.d/50-soxr.sh,dst=/stage.sh --mount=src=.cache/downloads/50-soxr_d24c000584012b62b406f09325af85575932219b972b87ab3e2b1037bdc97c6a.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
FROM stage-layer AS svtav1
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/50-svtav1.sh" STAGENAME="50-svtav1"
RUN --mount=src=scripts.d/50-svtav1.sh,dst=/stage.sh --mount=src=.cache/downloads/50-svtav1_39af65cdcf7144a6624639a3681e4d37c7f29dc03fd8df65d3b676acc098bdc7.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
FROM stage-layer AS twolame
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/50-twolame.sh" STAGENAME="50-twolame"
RUN --mount=src=scripts.d/50-twolame.sh,dst=/stage.sh --mount=src=.cache/downloads/50-twolame_b034b56f3c8caa730922980b6e8aca15c6f3b46e3fa98d3229c337aeb7858f71.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
FROM stage-layer AS uavs3d
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/50-uavs3d.sh" STAGENAME="50-uavs3d"
RUN --mount=src=scripts.d/50-uavs3d.sh,dst=/stage.sh --mount=src=.cache/downloads/50-uavs3d_f5c1983f0fc2360d5846298e08a8f89f2f345caa3beb83100ca9b48eff5ded6b.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
FROM stage-layer AS vaapi
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/50-vaapi/50-libva.sh" STAGENAME="50-libva"
RUN --mount=src=scripts.d/50-vaapi/50-libva.sh,dst=/stage.sh --mount=src=.cache/downloads/50-libva_12e3a5b0a3669406b4688f3654f98f2f2973e69b901b6d9e933d6a616f59f300.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
ENV SELF="scripts.d/50-vaapi/99-finalize.sh" STAGENAME="99-finalize"
RUN --mount=src=scripts.d/50-vaapi/99-finalize.sh,dst=/stage.sh run_stage /stage.sh
FROM stage-layer AS vapoursynth
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/50-vapoursynth.sh" STAGENAME="50-vapoursynth"
RUN --mount=src=scripts.d/50-vapoursynth.sh,dst=/stage.sh --mount=src=.cache/downloads/50-vapoursynth_f4eee5d1a9eee892e98591d1d5f16b2996098e481920a44246d39a1535e0ef19.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
FROM stage-layer AS vmaf
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/45-vmaf.sh" STAGENAME="45-vmaf"
RUN --mount=src=scripts.d/45-vmaf.sh,dst=/stage.sh --mount=src=.cache/downloads/45-vmaf_cb22395f5ad8546281e11320052f83a787913011e7769855ecd9a20c3b438805.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
FROM stage-layer AS vulkan
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/47-vulkan/40-vulkan-headers.sh" STAGENAME="40-vulkan-headers"
RUN --mount=src=scripts.d/47-vulkan/40-vulkan-headers.sh,dst=/stage.sh --mount=src=.cache/downloads/40-vulkan-headers_b7a9b005b1ca2170dd27a9184e441380e13ecee1420459d1fe67ae57f4f7dc5b.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
ENV SELF="scripts.d/47-vulkan/45-vulkan-loader.sh" STAGENAME="45-vulkan-loader"
RUN --mount=src=scripts.d/47-vulkan/45-vulkan-loader.sh,dst=/stage.sh --mount=src=.cache/downloads/45-vulkan-loader_070921beefb8c309978a67a1e2685e5db5022a3ed15a8354daea0a8153c67b47.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
ENV SELF="scripts.d/47-vulkan/50-shaderc.sh" STAGENAME="50-shaderc"
RUN --mount=src=scripts.d/47-vulkan/50-shaderc.sh,dst=/stage.sh --mount=src=.cache/downloads/50-shaderc_9a157e54724b4499a3af1eab37a7d8b6da37c236fbf8917cb118adc75ed5cea7.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
ENV SELF="scripts.d/47-vulkan/55-spirv-cross.sh" STAGENAME="55-spirv-cross"
RUN --mount=src=scripts.d/47-vulkan/55-spirv-cross.sh,dst=/stage.sh --mount=src=.cache/downloads/55-spirv-cross_8877def49401ef91048ae6cd5b111f9941463f362aca4045efd3f5f015705139.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
ENV SELF="scripts.d/47-vulkan/60-spirv-headers.sh" STAGENAME="60-spirv-headers"
RUN --mount=src=scripts.d/47-vulkan/60-spirv-headers.sh,dst=/stage.sh --mount=src=.cache/downloads/60-spirv-headers_fa97c71552c767fe86d0ba1d3e0430a5c4b4cc328e1edaa309deb9cccdc0ac02.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
ENV SELF="scripts.d/47-vulkan/99-enable.sh" STAGENAME="99-enable"
RUN --mount=src=scripts.d/47-vulkan/99-enable.sh,dst=/stage.sh run_stage /stage.sh
FROM stage-layer AS vvenc
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/50-vvenc.sh" STAGENAME="50-vvenc"
RUN --mount=src=scripts.d/50-vvenc.sh,dst=/stage.sh --mount=src=.cache/downloads/50-vvenc_62c703cb836193bf30f68c8dc95bdce4826409c347aa6ae6dd8bba9d0501bb46.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
FROM stage-layer AS xxhash
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/45-xxhash.sh" STAGENAME="45-xxhash"
RUN --mount=src=scripts.d/45-xxhash.sh,dst=/stage.sh --mount=src=.cache/downloads/45-xxhash_bd6cb2c4a3818a2c9aff0a6e71938353859e5dd853899b68b21f1bf05c93473c.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
FROM stage-layer AS zimg
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/50-zimg.sh" STAGENAME="50-zimg"
RUN --mount=src=scripts.d/50-zimg.sh,dst=/stage.sh --mount=src=.cache/downloads/50-zimg_7ac9b5905a13db62bae8b61a2a7b3806f25a5f3e173cc0c6c79edf9f38d8b437.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
FROM stage-layer AS zlib
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/20-zlib.sh" STAGENAME="20-zlib"
RUN --mount=src=scripts.d/20-zlib.sh,dst=/stage.sh --mount=src=.cache/downloads/20-zlib_1f8208a10e33c8bceba8f2d56f7a2de21085f157cf7964d1b62a3de71d3ab099.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
FROM stage-layer AS aom
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=vmaf $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/50-aom.sh" STAGENAME="50-aom"
RUN --mount=src=scripts.d/50-aom.sh,dst=/stage.sh --mount=src=.cache/downloads/50-aom_ade4a77dbc4f7f48f203200b943b707f2edb9f8f83a31e36be3a7e9ba2085971.tar.xz,dst=/cache.tar.xz --mount=src=patches/aom,dst=/patches run_stage /stage.sh
FROM stage-layer AS libjxl
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=brotli $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=lcms2 $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/50-libjxl/50-libjxl.sh" STAGENAME="50-libjxl"
RUN --mount=src=scripts.d/50-libjxl/50-libjxl.sh,dst=/stage.sh --mount=src=.cache/downloads/50-libjxl_ecdfbc56c22185bcf82280a2d56c3361391f5cb03ffd4ba911f380d47aeef662.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
FROM stage-layer AS libmp3lame
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=libiconv $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/50-libmp3lame.sh" STAGENAME="50-libmp3lame"
RUN --mount=src=scripts.d/50-libmp3lame.sh,dst=/stage.sh --mount=src=.cache/downloads/50-libmp3lame_a24c1634c6ccd9eea0519b83a13699d7d639a77d88294981d11b50d70e210908.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
FROM stage-layer AS libplacebo
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=vulkan $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=vulkan /opt/glslc /usr/bin/glslc
COPY --link --from=lcms2 $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=xxhash $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/50-libplacebo.sh" STAGENAME="50-libplacebo"
RUN --mount=src=scripts.d/50-libplacebo.sh,dst=/stage.sh --mount=src=.cache/downloads/50-libplacebo_2731032033ed53298570a009ccad08948e672e617705e693f9f644d4004f8460.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
FROM stage-layer AS libpng
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=zlib $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/25-libpng.sh" STAGENAME="25-libpng"
RUN --mount=src=scripts.d/25-libpng.sh,dst=/stage.sh --mount=src=.cache/downloads/25-libpng_b116ca028e8b2e89b20250fa746a61d8b3bcd84e2c835b620e00b3ec7168c1e7.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
FROM stage-layer AS libtheora
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=libogg $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/50-libtheora.sh" STAGENAME="50-libtheora"
RUN --mount=src=scripts.d/50-libtheora.sh,dst=/stage.sh --mount=src=.cache/downloads/50-libtheora_c5b1505081f2493a61c94a64ef8eef6de9b851447fab834bd5f9b6e35ee1d008.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
FROM stage-layer AS libvorbis
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=libogg $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/45-libvorbis.sh" STAGENAME="45-libvorbis"
RUN --mount=src=scripts.d/45-libvorbis.sh,dst=/stage.sh --mount=src=.cache/downloads/45-libvorbis_0ab43e5711b2585b0c19dd71023f5852d755c633bda0215caad53dc63c62a644.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
FROM stage-layer AS libxml2
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=libiconv $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/25-libxml2.sh" STAGENAME="25-libxml2"
RUN --mount=src=scripts.d/25-libxml2.sh,dst=/stage.sh --mount=src=.cache/downloads/25-libxml2_5cf7714299cc0179cbdfa80f24a5a8c8865e5410f9c37e2fc68e082caf601474.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
FROM stage-layer AS openssl
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=zlib $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/25-openssl.sh" STAGENAME="25-openssl"
RUN --mount=src=scripts.d/25-openssl.sh,dst=/stage.sh --mount=src=.cache/downloads/25-openssl_8c4985fba3e65ef5a4af4c0669169d8efe76f316f31578ac3c55e270e722d2c1.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
FROM stage-layer AS sdl
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=libiconv $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=libsamplerate $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/50-sdl.sh" STAGENAME="50-sdl"
RUN --mount=src=scripts.d/50-sdl.sh,dst=/stage.sh --mount=src=.cache/downloads/50-sdl_6c48f7858dad9dbc5a165fd057239052abab29e235383141635bae4213613508.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
FROM stage-layer AS xz
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=libiconv $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/25-xz.sh" STAGENAME="25-xz"
RUN --mount=src=scripts.d/25-xz.sh,dst=/stage.sh --mount=src=.cache/downloads/25-xz_daef3ed3e8b06207b56a32643c8090edad0c5dd10dbc130c3432434bbe4ee9b3.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
FROM stage-layer AS fonts
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=libiconv $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=libxml2 $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/45-fonts/25-freetype.sh" STAGENAME="25-freetype"
RUN --mount=src=scripts.d/45-fonts/25-freetype.sh,dst=/stage.sh --mount=src=.cache/downloads/25-freetype_8fd04146ad8819b8a82c3fb6be8db214d06276fec9475d7bfdf05a82ed04c7da.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
ENV SELF="scripts.d/45-fonts/35-fontconfig.sh" STAGENAME="35-fontconfig"
RUN --mount=src=scripts.d/45-fonts/35-fontconfig.sh,dst=/stage.sh --mount=src=.cache/downloads/35-fontconfig_596c5e1faeb91e3ead2363dfb00ca42d2630c21b001680f3ca12455023289ada.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
ENV SELF="scripts.d/45-fonts/45-harfbuzz.sh" STAGENAME="45-harfbuzz"
RUN --mount=src=scripts.d/45-fonts/45-harfbuzz.sh,dst=/stage.sh --mount=src=.cache/downloads/45-harfbuzz_bd1d8cff4ddaf7012a50497ea084a1e2c08a4bed59f75bf3b64f06382989ba8f.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
ENV SELF="scripts.d/45-fonts/50-freetype.sh" STAGENAME="50-freetype"
RUN --mount=src=scripts.d/45-fonts/50-freetype.sh,dst=/stage.sh --mount=src=.cache/downloads/50-freetype_8fd04146ad8819b8a82c3fb6be8db214d06276fec9475d7bfdf05a82ed04c7da.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
FROM stage-layer AS libaribb24
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=zlib $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=libpng $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/50-libaribb24.sh" STAGENAME="50-libaribb24"
RUN --mount=src=scripts.d/50-libaribb24.sh,dst=/stage.sh --mount=src=.cache/downloads/50-libaribb24_3dd74ffb861f7ef9133dab074b9845408d84ebc49db9aee5d91829efba6d52ce.tar.xz,dst=/cache.tar.xz --mount=src=patches/aribb24,dst=/patches run_stage /stage.sh
FROM stage-layer AS libssh
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=zlib $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=openssl $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/50-libssh.sh" STAGENAME="50-libssh"
RUN --mount=src=scripts.d/50-libssh.sh,dst=/stage.sh --mount=src=.cache/downloads/50-libssh_eb8de089b2e83cc071bf45db1ef1eebe4401deb060b00dd7e22761ee8d659c61.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
FROM stage-layer AS openmpt
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=libogg $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=zlib $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=libvorbis $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/50-openmpt.sh" STAGENAME="50-openmpt"
RUN --mount=src=scripts.d/50-openmpt.sh,dst=/stage.sh --mount=src=.cache/downloads/50-openmpt_80e3bda8740b8055c9db8b0a551d6da2f70002b9d19eefc7c5d840812b473710.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
FROM stage-layer AS srt
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=zlib $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=openssl $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/50-srt.sh" STAGENAME="50-srt"
RUN --mount=src=scripts.d/50-srt.sh,dst=/stage.sh --mount=src=.cache/downloads/50-srt_c2c4430c44fde3976ff919a7dd84e2717d3bcd062e48d2a3687eb9a266404105.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
FROM stage-layer AS libaribcaption
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=libiconv $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=libxml2 $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=fonts $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/50-libaribcaption.sh" STAGENAME="50-libaribcaption"
RUN --mount=src=scripts.d/50-libaribcaption.sh,dst=/stage.sh --mount=src=.cache/downloads/50-libaribcaption_0a0d5fec72319a6cbe8fb7e19cfe1d4cae7adccf28af0ad37479b60609e19cbf.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
FROM stage-layer AS libass
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=libiconv $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=libxml2 $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=fonts $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=fribidi $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=libunibreak $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/50-libass.sh" STAGENAME="50-libass"
RUN --mount=src=scripts.d/50-libass.sh,dst=/stage.sh --mount=src=.cache/downloads/50-libass_011032146164e8e7c81ddfec8e6c59188307499c526e5178c25c27b6987b1db8.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
FROM stage-layer AS libbluray
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=libiconv $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=libxml2 $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=fonts $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=libudfread $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/50-libbluray.sh" STAGENAME="50-libbluray"
RUN --mount=src=scripts.d/50-libbluray.sh,dst=/stage.sh --mount=src=.cache/downloads/50-libbluray_a1a442d109f9d870cbf1476c1b5e866e0c037080b2a6394cc0b7fc70f5c4248b.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
FROM stage-layer AS librsvg
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=libiconv $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=libxml2 $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=zlib $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=dav1d $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=fonts $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=fribidi $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=libffi $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=libpng $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=pcre2 $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=pixman $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/50-librsvg/10-glib.sh" STAGENAME="10-glib"
RUN --mount=src=scripts.d/50-librsvg/10-glib.sh,dst=/stage.sh --mount=src=.cache/downloads/10-glib_69bfe787bee2a03cad908f5094afe051c9f80060fb0064f53d3e52612f5d186d.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
ENV SELF="scripts.d/50-librsvg/20-cairo.sh" STAGENAME="20-cairo"
RUN --mount=src=scripts.d/50-librsvg/20-cairo.sh,dst=/stage.sh --mount=src=.cache/downloads/20-cairo_e310758cea3334a40e6e1307b9111c2e8f2bfa30704d466cb2462acf2397579f.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
ENV SELF="scripts.d/50-librsvg/30-pango.sh" STAGENAME="30-pango"
RUN --mount=src=scripts.d/50-librsvg/30-pango.sh,dst=/stage.sh --mount=src=.cache/downloads/30-pango_5c9c98c4c5b83e696a401f8881ef20b4ebc4a42e59ccc1b2d2cf2695a3923c3c.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
ENV SELF="scripts.d/50-librsvg/99-librsvg.sh" STAGENAME="99-librsvg"
RUN --mount=src=scripts.d/50-librsvg/99-librsvg.sh,dst=/stage.sh --mount=src=.cache/downloads/99-librsvg_0eb8f4ae45540d8c81fc8df65958c5d11bf9c25ebcc91b45b1039214312413da.tar.xz,dst=/cache.tar.xz run_stage /stage.sh
FROM stage-layer AS rustdedup
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=libiconv $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=libxml2 $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=zlib $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=dav1d $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=fonts $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=fribidi $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=libffi $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=libpng $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=pcre2 $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=pixman $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=rav1e $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=librsvg $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
ENV SELF="scripts.d/55-rustdedup.sh" STAGENAME="55-rustdedup"
RUN --mount=src=scripts.d/55-rustdedup.sh,dst=/stage.sh run_stage /stage.sh
FROM base-layer AS combine-layer
COPY --link --from=mingw /opt/mingw/. /
COPY --link --from=mingw /opt/mingw/. /opt/mingw
COPY --link --from=mingw-std-threads $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=libiconv $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=zlib $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=libxml2 $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=libogg $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=vmaf $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=libpng $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=fonts $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=fribidi $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=libunibreak $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=libudfread $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=openssl $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=brotli $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=lcms2 $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=vulkan $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=vulkan /opt/glslc /usr/bin/glslc
COPY --link --from=xxhash $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=dav1d $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=libffi $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=pcre2 $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=pixman $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=libvorbis $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=rav1e $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=librsvg $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=libsamplerate $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=gmp $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=xz $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=lcevcdec $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=opencl $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=amf $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=aom $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=chromaprint $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=ffnvcodec $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=gme $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=kvazaar $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=libaribb24 $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=libaribcaption $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=libass $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=libbluray $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=libjxl $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=libmp3lame $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=libopus $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=libplacebo $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=librist $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=libssh $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=libtheora $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=libvpx $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=libwebp $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=libzmq $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=lilv $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=onevpl $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=openal $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=openapv $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=opencore-amr $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=openh264 $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=openjpeg $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=openmpt $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=rustdedup $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=sdl $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=snappy $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=soxr $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=srt $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=svtav1 $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=twolame $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=uavs3d $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=vaapi $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=vapoursynth $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=vvenc $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
COPY --link --from=zimg $FFBUILD_DESTPREFIX/. $FFBUILD_PREFIX
FROM base-layer
COPY --link --from=combine-layer $FFBUILD_PREFIX/. $FFBUILD_PREFIX
COPY --link --from=combine-layer /opt/mingw/. /
COPY --link --from=vulkan /opt/glslc /usr/bin/glslc
ENV \
    FF_CONFIGURE="--enable-version3 --disable-debug --enable-shared --disable-static --disable-w32threads --enable-pthreads --enable-iconv --enable-zlib --enable-libxml2 --enable-libvmaf --enable-fontconfig --enable-libharfbuzz --enable-libfreetype --enable-libfribidi --enable-lcms2 --enable-vulkan --enable-libdav1d --enable-libvorbis --enable-librav1e --enable-librsvg --disable-libxcb --disable-xlib --disable-libpulse --enable-gmp --enable-lzma --enable-liblcevc-dec --enable-opencl --enable-amf --enable-libaom --disable-avisynth --enable-chromaprint --disable-libdavs2 --disable-libdvdread --disable-libdvdnav --disable-libfdk-aac --enable-ffnvcodec --enable-cuda-llvm --disable-frei0r --enable-libgme --enable-libkvazaar --enable-libaribb24 --enable-libaribcaption --enable-libass --enable-libbluray --enable-libjxl --enable-libmp3lame --enable-libopus --enable-libplacebo --enable-librist --enable-libssh --enable-libtheora --enable-libvpx --enable-libwebp --enable-libzmq --enable-lv2 --enable-libvpl --enable-openal --enable-liboapv --enable-libopencore-amrnb --enable-libopencore-amrwb --enable-libopenh264 --enable-libopenjpeg --enable-libopenmpt --disable-librubberband --enable-schannel --enable-sdl2 --enable-libsnappy --enable-libsoxr --enable-libsrt --enable-libsvtav1 --enable-libtwolame --enable-libuavs3d --disable-libdrm --enable-vaapi --enable-vapoursynth --disable-libvidstab --enable-libvvenc --disable-whisper --disable-libx264 --disable-libx265 --disable-libxavs2 --disable-libxvid --enable-libzimg --disable-libzvbi" \
    FF_CFLAGS="-DLIBTWOLAME_STATIC" \
    FF_CXXFLAGS="" \
    FF_LDFLAGS="-pthread" \
    FF_LDEXEFLAGS="" \
    FF_LIBS="-lgomp"

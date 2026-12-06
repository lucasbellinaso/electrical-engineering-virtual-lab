# tscircuit schematic symbols

Upstream: https://github.com/tscircuit/schematic-symbols/tree/72745d3a3362e2bf3ca4b2dcd6f720d1584f1175/assets/symbols
Commit: 72745d3a3362e2bf3ca4b2dcd6f720d1584f1175
MIT license from repository root, preserved in LICENSE.
Original assets (Git blob SHA):
- LICENSE: c6eb8e93d68bae484d72a97bcdd2b5a0797b5dfe
- resistor.svg: 47261cf98aa4f31e0abc7b6864ecfff136355466
- capacitor.svg: 88b1b64a335000c0354ca01c9a3ec0a9f79c1995
- inductor.svg: b201f3fa03a2d11297df63b9cc574932d03f1006
- diode.svg: fb503ac65d366b09f2f4292ef166ba1cf1899abe
- ground.svg: 5c90fe53a02807875aa14789c76748939e3197d3

Unmodified source assets. No assumption of matching pin geometry with spice-ts.
Use as image resources, not as unsanitized inline markup.

## Additional SVG symbols (Git blob SHA, path assets/symbols/X.svg)
- battery.svg: 9ec0df7d08eb9beda5cbf7379e36d7cff845470f
- capacitor_polarized.svg: b0e8fe8f6030c6642d3a6ef64b6bd65dde0fa5ff
- current_source.svg: 44174768c57361945d9432d720413692b56ebbb9
- fuse.svg: 9b749732b8eab3012506ee84effd80013abf3cfd
- led.svg: 7a2c08bb064a1fb6607a222221f80ad47020caba
- n_channel_e_mosfet_transistor.svg: 89556e90f98d17e98ad60693ecd71faae87823ab
- njfet_transistor.svg: 31235036fb7427ac1b46d62564b61c9ab975f38c
- npn_bipolar_transistor.svg: e92dc56e41b105a2b047d1ace3aaef78b87a3fca
- opamp_no_power.svg: 3cfedbeae354ed494ab9f7ec160d719cf1182077
- opamp_with_power.svg: b13bb120325594857c027abab817ae67025f43a6
- p_channel_e_mosfet_transistor.svg: 3cc4c91feee9ad89a95b32f1a3b1e3a5923d04fc
- pjfet_transistor.svg: e86d02ef6e048cd080f903c91256d6773cbe1bf4
- pnp_bipolar_transistor.svg: b50f6a73cf4e388cabf2d8ed54711ddf16c09fed
- potentiometer.svg: df748198164937e933b327d8102843d46b3c4194
- schottky_diode.svg: 2dffe460a9d17a996b0bd4af0b1188166d1536c2
- spdt_switch.svg: 18e9e66df6c60aa3c1f68b7cc3106de40ab96272
- spst_switch.svg: 2e3a6091c05175ec655c2ed4721bd40d497e43d4
- vcc.svg: ab9af1c7ffe7750e8e2351a51f76a4d3e07d623e
- zener_diode.svg: 57303a6669ce39a290affbbdc235d2146dd25468

## Pin and geometry data (Git blob SHA, path assets/generated/X.json)
- JSON `refblocks` are the pin positions. Verified: JSON y points up, SVG y points down (see docs/SCHEMATIC.md, "tscircuit pin geometry"); convert with (x, -y).
- generated/battery.json: 6382f6dddfe53d16077a6595cb9b6f75dd2dfea8
- generated/capacitor.json: dd444869e67e71b8e4e06808c0f48c8743798c31
- generated/capacitor_polarized.json: 30889f83f37f067dc9b6ced86b596019f565f92e
- generated/current_source.json: 3fe83cf222b0d07b23b5be77b51f2825a748b31a
- generated/diode.json: 3d39fbe6cb0fb858f892413cf0138abe705ccfd1
- generated/fuse.json: 40a75a78ea53cd34a5b0fdee849449b6e52fe843
- generated/ground.json: ec48f7ee439db9c18019fc789241775aca26f606
- generated/inductor.json: a1bb039c128a36d82767e0bf6e124ca30d3a7b65
- generated/led.json: e89587f5a8ffbd1ab25141c8e5559f3786d48251
- generated/n_channel_e_mosfet_transistor.json: bd08bbc8dad6342848b679cb4e5d0a38a3b0967f
- generated/njfet_transistor.json: 387bf435aa21394a04294c7d63f41a23676b018d
- generated/npn_bipolar_transistor.json: 7e87c5fe93e3cab74df759e579c7cc5d462ee416
- generated/opamp_no_power.json: 4cc58c46af7886501e5667d1047ad5b8d83492f5
- generated/opamp_with_power.json: dcc8f7b960588d4118adb187c057000eae3beb97
- generated/p_channel_e_mosfet_transistor.json: ef28958e7d1cc8d4473db8d1c6204b8bc8fdd399
- generated/pjfet_transistor.json: 4cccddf7c907a871779ed6168cdf16a1fb77511d
- generated/pnp_bipolar_transistor.json: 5a4cfc5563cd0d01a69a76e15bfa18175915bdd7
- generated/potentiometer.json: 87ca8fe9648822e827735bf8171c1323b41709bf
- generated/resistor.json: 4d096222377e66ea2e879e623883dbb30dccb170
- generated/schottky_diode.json: 3eee018118a58d8a15b944becd89eaefd531573c
- generated/spdt_switch.json: 65e6e87f649bef5a63b7b37e089b05643033fbb0
- generated/spst_switch.json: 570d1e48e20a81a624b1ecaa29df9baf86672ca8
- generated/vcc.json: eb6ad5214b473b2ed43ee9eab95c6bc710bb4197
- generated/zener_diode.json: f0713b17ffe38072938c3c87c42e50d18bd54cf1

## Notes
- Symbol drawing provenance is not documented upstream (residual risk).
- Directional TS builders and tooling are not vendored.
- Use these as image resources or data, not as unsanitized inline markup.

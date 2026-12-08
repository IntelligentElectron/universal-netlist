/**
 * A small IPC-2581 board for tests: two layers, a resistor on each side, one track on
 * each layer joined by a via, and a rectangular outline. Lengths are millimetres.
 */

const pad = (ref: string, pin: string, x: number, y: number, figure: string, mirror = false) =>
  `<Pad padstackDefRef="SMD"><PinRef pin="${pin}" componentRef="${ref}"/>` +
  `<Xform rotation="90"${mirror ? ' mirror="true"' : ""}/><Location x="${x}" y="${y}"/>` +
  `<StandardPrimitiveRef id="${figure}"/></Pad>`;

const track = (x1: number, x2: number) =>
  `<Features><Polyline><PolyBegin x="${x1}" y="4.2"/><PolyStepSegment x="${x2}" y="4.2"/>` +
  `<LineDescRef id="W02"/></Polyline></Features>`;

const VIA_PAD =
  '<Set net="A" padUsage="VIA"><Pad padstackDefRef="VIA"><Location x="8" y="4.2"/>' +
  '<StandardPrimitiveRef id="VIAPAD"/></Pad></Set>';

/** The sample, with `extra` put inside its `Step` after the layer features. */
export const ipc2581Sample = (extra = ""): string => `<?xml version="1.0" encoding="UTF-8"?>
<IPC-2581 revision="C" xmlns="http://webstds.ipc.org/2581">
  <!-- a comment with a <Layer name="NOT_A_LAYER"/> in it -->
  <Content>
    <DictionaryStandard units="MILLIMETER">
      <EntryStandard id="RECT"><RectCenter width="1.0" height="0.6"/></EntryStandard>
      <EntryStandard id="MASK"><RectCenter width="1.1" height="0.7"/></EntryStandard>
      <EntryStandard id="VIAPAD"><Circle diameter="0.6"/></EntryStandard>
    </DictionaryStandard>
    <DictionaryLineDesc units="MILLIMETER">
      <EntryLineDesc id="W02"><LineDesc lineEnd="ROUND" lineWidth="0.2"/></EntryLineDesc>
    </DictionaryLineDesc>
  </Content>
  <Ecad name="sample">
    <CadHeader units="MILLIMETER">
      <Spec name="FR4"><Dielectric type="DIELECTRIC_CONSTANT"><Property value="4.2"/></Dielectric></Spec>
    </CadHeader>
    <CadData>
      <Layer name="TOP" layerFunction="CONDUCTOR" side="TOP" polarity="POSITIVE"/>
      <Layer name="BOTTOM" layerFunction="CONDUCTOR" side="BOTTOM" polarity="POSITIVE"/>
      <Layer name="SM_TOP" layerFunction="SOLDERMASK" side="TOP" polarity="POSITIVE"/>
      <Layer name="SM_BOTTOM" layerFunction="SOLDERMASK" side="BOTTOM" polarity="POSITIVE"/>
      <Layer name="DRILL" layerFunction="DRILL" side="ALL" polarity="POSITIVE"/>
      <Step name="board">
        <PadStackDef name="SMD">
          <PadstackPadDef layerRef="TOP" padUse="REGULAR"><Location x="0" y="0"/><StandardPrimitiveRef id="RECT"/></PadstackPadDef>
          <PadstackPadDef layerRef="SM_TOP" padUse="REGULAR"><Location x="0" y="0"/><StandardPrimitiveRef id="MASK"/></PadstackPadDef>
        </PadStackDef>
        <PadStackDef name="VIA">
          <PadstackHoleDef name="VIA" diameter="0.3" platingStatus="VIA" plusTol="0" minusTol="0" x="0" y="0"/>
          <PadstackPadDef layerRef="TOP" padUse="REGULAR"><Location x="0" y="0"/><StandardPrimitiveRef id="VIAPAD"/></PadstackPadDef>
          <PadstackPadDef layerRef="BOTTOM" padUse="REGULAR"><Location x="0" y="0"/><StandardPrimitiveRef id="VIAPAD"/></PadstackPadDef>
        </PadStackDef>
        <Profile><Polygon>
          <PolyBegin x="0" y="0"/><PolyStepSegment x="20" y="0"/><PolyStepSegment x="20" y="10"/>
          <PolyStepSegment x="0" y="10"/><PolyStepSegment x="0" y="0"/>
        </Polygon></Profile>
        <Package name="R0603" type="OTHER">
          <Pin number="1" type="SURFACE"><Location x="-0.8" y="0"/><StandardPrimitiveRef id="RECT"/></Pin>
          <Pin number="2" type="SURFACE"><Location x="0.8" y="0"/><StandardPrimitiveRef id="RECT"/></Pin>
        </Package>
        <Component refDes="R1" packageRef="R0603" layerRef="TOP" part="RES &amp; 10K">
          <Xform rotation="90"/><Location x="5" y="5"/>
        </Component>
        <Component refDes="R2" packageRef="R0603" layerRef="BOTTOM" part="RES">
          <Xform rotation="90" mirror="true"/><Location x="10" y="5"/>
        </Component>
        <LogicalNet name="A"><PinRef pin="1" componentRef="R1"/><PinRef pin="1" componentRef="R2"/></LogicalNet>
        <LogicalNet name="B"><PinRef pin="2" componentRef="R1"/><PinRef pin="2" componentRef="R2"/></LogicalNet>
        <LayerFeature layerRef="TOP">
          <Set net="A">${pad("R1", "1", 5, 4.2, "RECT")}</Set>
          <Set net="B">${pad("R1", "2", 5, 5.8, "RECT")}</Set>
          <Set net="A">${track(5, 8)}</Set>
          ${VIA_PAD}
        </LayerFeature>
        <LayerFeature layerRef="BOTTOM">
          <Set net="A">${pad("R2", "1", 10, 4.2, "RECT", true)}</Set>
          <Set net="B">${pad("R2", "2", 10, 5.8, "RECT", true)}</Set>
          <Set net="A">${track(8, 10)}</Set>
          ${VIA_PAD}
        </LayerFeature>
        <LayerFeature layerRef="SM_TOP">
          <Set>${pad("R1", "1", 5, 4.2, "MASK")}</Set>
          <Set>${pad("R1", "2", 5, 5.8, "MASK")}</Set>
        </LayerFeature>
        <LayerFeature layerRef="SM_BOTTOM">
          <Set>${pad("R2", "1", 10, 4.2, "MASK", true)}</Set>
          <Set>${pad("R2", "2", 10, 5.8, "MASK", true)}</Set>
        </LayerFeature>
        <LayerFeature layerRef="DRILL">
          <Set net="A"><Hole name="H1" diameter="0.3" platingStatus="VIA" plusTol="0" minusTol="0" x="8" y="4.2"/></Set>
        </LayerFeature>
        ${extra}
      </Step>
    </CadData>
  </Ecad>
</IPC-2581>
`;

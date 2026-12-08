import { describe, expect, it } from "vitest";
import { allegroStackup, ipc2581Stackup } from "./stackup.js";

// Inline documents in the three forms the IPC-2581 fixtures use, so these readers are tested
// where the downloaded fixtures are absent.

/** RevB and RevC: each stackup layer names a Spec. Lengths in inches. */
const WITH_SPECS = `<IPC-2581 revision="C">
  <Ecad name="Design">
    <CadHeader units="INCH">
      <Spec name="SPEC_LAYER_TOP">
        <General type="MATERIAL">
          <Property text="COPPER"/>
          </General>
        <General type="OTHER" comment="LAYER_TYPE">
          <Property text="CONDUCTOR"/>
          </General>
        <Conductor type="CONDUCTIVITY">
          <Property value="595900.000" unit="MHO/CM"/>
          </Conductor>
        <Dielectric type="DIELECTRIC_CONSTANT">
          <Property value="1.000"/>
          </Dielectric>
        </Spec>
      <Spec name="SPEC_LAYER_D2">
        <General type="MATERIAL">
          <Property text="FR-4"/>
          </General>
        <Dielectric type="DIELECTRIC_CONSTANT">
          <Property value="4.500"/>
          </Dielectric>
        <Dielectric type="LOSS_TANGENT">
          <Property value="0.035"/>
          </Dielectric>
        </Spec>
      </CadHeader>
    <CadData>
      <Layer name="TOP" layerFunction="CONDUCTOR" side="TOP" polarity="POSITIVE"/>
      <Layer name="D2" layerFunction="DIELPREG" side="INTERNAL" polarity="POSITIVE"/>
      <Layer name="GND" layerFunction="PLANE" side="INTERNAL" polarity="POSITIVE"/>
      <Stackup name="PRIMARY" overallThickness="0.010">
        <StackupGroup name="GROUP_PRIMARY" thickness="0.010">
          <StackupLayer layerOrGroupRef="TOP" thickness="0.001" sequence="1">
            <SpecRef id="SPEC_LAYER_TOP"/>
            </StackupLayer>
          <StackupLayer layerOrGroupRef="D2" thickness="0.008" sequence="2">
            <SpecRef id="SPEC_LAYER_D2"/>
            </StackupLayer>
          <StackupLayer layerOrGroupRef="GND" thickness="0.001" sequence="3"/>
          </StackupGroup>
        </Stackup>
      </CadData>
    </Ecad>
</IPC-2581>`;

/** RevA: each stackup layer carries its own attributes. Lengths in millimetres. */
const WITH_ATTRIBUTES = `<IPC-2581 revision="A">
  <Layer name="TOP" layerFunction="CONDUCTOR" side="TOP" polarity="POSITIVE"/>
  <Stackup overallThickness="0.2" whereMeasured="OTHER">
    <StackupGroup name="AllStackupLayers" thickness="0.2">
      <StackupLayer layerOrGroupRef="SURFACE1" materialType="AIR" thickness="0.0">
        <NonstandardAttribute name="LAYER_TYPE" value="SURFACE" type="STRING"/>
        <NonstandardAttribute name="LAYER_DIELECTRIC_CONSTANT" value="1.000000" type="DOUBLE"/>
        </StackupLayer>
      <StackupLayer layerOrGroupRef="TOP" materialType="COPPER" thickness="0.0457">
        <NonstandardAttribute name="LAYER_TYPE" value="CONDUCTOR" type="STRING"/>
        <NonstandardAttribute name="LAYER_THERMAL_CONDUCTIVITY" value="  3.98 w/cm-degC" type="STRING"/>
        </StackupLayer>
      </StackupGroup>
    </Stackup>
</IPC-2581>`;

/** One line, one group per conductor, the layers inside it drawn layers of no thickness. */
const GROUP_PER_CONDUCTOR =
  '<IPC-2581><Layer name="Conductive1" side="TOP" layerFunction="SIGNAL"/>' +
  '<Layer name="Resist-A" side="TOP" layerFunction="SOLDERMASK"/>' +
  '<Stackup overallThickness="1.62"><StackupGroup thickness="0.018" stackupGroupName="Conductive1">' +
  '<StackupLayer thickness="0" materialType="dummy" layerOrGroupRef="Resist-A"/>' +
  "</StackupGroup></Stackup></IPC-2581>";

describe("ipc2581Stackup", () => {
  it("reads layers through the Spec each one names", () => {
    expect(ipc2581Stackup(WITH_SPECS, 25_400)).toEqual({
      layers: [
        {
          name: "TOP",
          type: "conductor",
          thickness: 25.4,
          material: "COPPER",
          dielectricConstant: 1,
          attributes: { CONDUCTIVITY: "595900.000 MHO/CM" },
        },
        {
          name: "D2",
          type: "dielectric",
          thickness: 203.2,
          material: "FR-4",
          dielectricConstant: 4.5,
          lossTangent: 0.035,
        },
        { name: "GND", type: "plane", thickness: 25.4 },
      ],
      totalThickness: 254,
    });
  });

  it("reads layers through their own attributes, and a type from LAYER_TYPE", () => {
    expect(ipc2581Stackup(WITH_ATTRIBUTES, 1_000)).toEqual({
      layers: [
        { name: "SURFACE1", type: "surface", thickness: 0, material: "AIR", dielectricConstant: 1 },
        {
          name: "TOP",
          type: "conductor",
          thickness: 45.7,
          material: "COPPER",
          attributes: { LAYER_THERMAL_CONDUCTIVITY: "3.98 w/cm-degC" },
        },
      ],
      totalThickness: 200,
    });
  });

  it("gives a row to a group named after a layer", () => {
    expect(ipc2581Stackup(GROUP_PER_CONDUCTOR, 1_000)).toEqual({
      layers: [
        { name: "Conductive1", type: "conductor", thickness: 18 },
        { name: "Resist-A", type: "mask", thickness: 0, material: "dummy" },
      ],
      totalThickness: 1620,
    });
  });

  it("returns nothing for a document without a Stackup", () => {
    expect(ipc2581Stackup('<IPC-2581 revision="C"><Content/></IPC-2581>', 1)).toBeUndefined();
  });
});

describe("allegroStackup", () => {
  const copper = [
    { name: "TOP", plane: false },
    { name: "GND", plane: true },
  ];
  const row = (type: string, thickness: string) => ({
    type,
    attributes: { CDS_LAYER_MATERIAL: "X", CDS_LAYER_THICKNESS: thickness },
  });
  const crossSection = (types: string[]) => ({
    name: "PRIMARY",
    attributes: {},
    references: [],
    members: [],
    crossSection: { layers: types.map((t) => row(t, "0.03")) },
  });

  it("names copper rows after the copper layers and the others by type and position", () => {
    const layers = allegroStackup(
      crossSection(["SURFACE", "CONDUCTOR", "DIELECTRIC", "PLANE", "SURFACE"]),
      copper
    );
    expect(layers.map((l) => [l.name, l.type, l.thickness])).toEqual([
      ["SURFACE 1", "surface", 30],
      ["TOP", "conductor", 30],
      ["DIELECTRIC 1", "dielectric", 30],
      ["GND", "plane", 30],
      ["SURFACE 2", "surface", 30],
    ]);
  });

  it("lists the copper layers alone without a cross-section, or with one that does not match", () => {
    const fallback = [
      { name: "TOP", type: "conductor" },
      { name: "GND", type: "plane" },
    ];
    expect(allegroStackup(undefined, copper)).toEqual(fallback);
    expect(allegroStackup(crossSection(["SURFACE", "CONDUCTOR", "SURFACE"]), copper)).toEqual(
      fallback
    );
  });
});

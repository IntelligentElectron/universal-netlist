import { describe, expect, it } from "vitest";
import { readIpcSpecs } from "./specs.js";

// Written as the RevC fixtures write a layer Spec, plus a tolerance and an impedance
// requirement, which no fixture on hand carries.
const DOC = `<IPC-2581 revision="C">
  <Content/>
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
        </Spec>
      <Spec name="Z50">
        <Impedance type="IMPEDANCE">
          <Property value="50" unit="OHM" tolPlus="10" tolMinus="10" tolPercent="true"/>
          </Impedance>
        <Impedance type="IMPEDANCE">
          <Property value="100" unit="OHM"/>
          </Impedance>
        </Spec>
      </CadHeader>
    <CadData>
      <Layer name="TOP" layerFunction="CONDUCTOR" side="TOP" polarity="POSITIVE">
        <SpecRef id="Z50"/>
        </Layer>
      <Stackup name="PRIMARY" overallThickness="0.047">
        <StackupGroup name="GROUP_PRIMARY" thickness="0.047">
          <StackupLayer layerOrGroupRef="TOP" thickness="0.001" sequence="1">
            <SpecRef id="SPEC_LAYER_TOP"/>
            </StackupLayer>
          </StackupGroup>
        </Stackup>
      </CadData>
    </Ecad>
</IPC-2581>`;

describe("readIpcSpecs", () => {
  it("reads each Spec's elements as attributes and its referrers as members", () => {
    expect(readIpcSpecs(DOC)).toEqual([
      {
        name: "SPEC_LAYER_TOP",
        attributes: {
          "General.MATERIAL": { value: "COPPER" },
          "General.LAYER_TYPE": { value: "CONDUCTOR" },
          "Conductor.CONDUCTIVITY": { value: "595900.000 MHO/CM" },
        },
        references: [],
        members: [{ kind: "Layer", name: "TOP" }],
      },
      {
        name: "Z50",
        attributes: { "Impedance.IMPEDANCE": { value: "50 OHM (+10%/-10%); 100 OHM" } },
        references: [],
        members: [{ kind: "Layer", name: "TOP" }],
      },
    ]);
  });

  it("returns nothing for a document without Spec entries", () => {
    expect(readIpcSpecs('<IPC-2581 revision="A"><Content/></IPC-2581>')).toEqual([]);
  });
});

import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { RunGuide, type RunGuideProps } from "./RunGuide";

const PROPS: RunGuideProps = {
  root: "/p",
  dirName: "0003-x",
  config: null,
  exampleKeys: [],
  knownMetricNames: [],
  experimentsMd: "current",
  defaultOpen: true,
};

afterEach(cleanup);

describe("RunGuide", () => {
  it("stays open when defaultOpen turns false later (another node got the first result)", () => {
    const { container, rerender } = render(<RunGuide {...PROPS} defaultOpen />);
    const details = container.querySelector("details");
    expect(details?.open).toBe(true);
    rerender(<RunGuide {...PROPS} defaultOpen={false} />);
    expect(container.querySelector("details")?.open).toBe(true);
  });

  it("starts closed when the project already has results", () => {
    const { container } = render(<RunGuide {...PROPS} defaultOpen={false} />);
    expect(container.querySelector("details")?.open).toBe(false);
  });
});

import {
  rewriteBackgroundImages,
  rewriteImageAttribute,
  type ResolveImage,
} from "../../../../../../utils/htmlImageReferences/imageAttributes";

const imageAttributes = ["src", "srcset", "style"] as const;

export function createCanvasImageProjection(resolve: ResolveImage) {
  let canvas: Document | undefined;
  const originals = new WeakMap<
    Element,
    Map<string, { authored: string; displayed: string }>
  >();

  function project(
    element: Element,
    property: string,
    current: string,
    render: (value: string) => string,
    write: (value: string) => void,
  ) {
    let sources = originals.get(element);
    const previous = sources?.get(property);
    const authored =
      previous?.displayed === current ? previous.authored : current;
    const displayed = render(authored);
    if (displayed === authored) {
      sources?.delete(property);
    } else {
      if (!sources) {
        sources = new Map();
        originals.set(element, sources);
      }
      sources.set(property, { authored, displayed });
    }
    if (displayed !== current) write(displayed);
  }

  // GrapesJS serializes its component models. Keep scoped URLs in the canvas DOM.
  function refresh() {
    canvas
      ?.querySelectorAll(
        "img[src], img[srcset], picture > source[srcset], [style], style",
      )
      .forEach((element) => {
        const tag = element.localName;
        for (const attr of imageAttributes) {
          const current = element.getAttribute(attr);
          if (current === null) {
            originals.get(element)?.delete(attr);
            continue;
          }
          project(
            element,
            attr,
            current,
            (value) =>
              rewriteImageAttribute(
                tag,
                element.parentElement?.localName,
                attr,
                value,
                resolve,
              ),
            (value) => element.setAttribute(attr, value),
          );
        }
        if (tag === "style") {
          project(
            element,
            "stylesheet",
            element.textContent ?? "",
            (css) => rewriteBackgroundImages(css, "stylesheet", resolve),
            (css) => {
              element.textContent = css;
            },
          );
        }
      });
  }

  const observer = new MutationObserver(refresh);
  return {
    setDocument(document: Document | undefined) {
      if (document !== canvas) {
        observer.disconnect();
        canvas = document;
        if (canvas?.documentElement) {
          observer.observe(canvas.documentElement, {
            subtree: true,
            childList: true,
            characterData: true,
            attributes: true,
            attributeFilter: [...imageAttributes],
          });
        }
      }
      refresh();
    },
    refresh,
    dispose: () => observer.disconnect(),
  };
}

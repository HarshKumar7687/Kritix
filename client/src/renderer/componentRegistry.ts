import { componentTypes, type ComponentNode, type ComponentType, type JsonObject, type JsonValue } from "@kritix/shared";

export interface ComponentRuntimeAdapter {
  type: ComponentType;
  defaultBindingProp?: string | undefined;
  supportsMotion: true;
  supportsDataAction: boolean;
}

const defaultBindingProps: Partial<Record<ComponentType, string>> = {
  Heading: "text",
  Text: "text",
  Button: "text",
  Link: "text",
  Hero: "title",
  Image: "src",
  MapCard: "location",
  Video: "src",
  Avatar: "name",
  Quote: "text",
  Stat: "value",
  Callout: "message",
  Chart: "data",
  List: "items",
  Table: "rows",
  Timeline: "items",
  FeatureList: "items",
  MetricGrid: "metrics",
  ProductCard: "title",
  Announcement: "text",
  Progress: "value",
  Rating: "value",
  Input: "value",
  Textarea: "value",
  Select: "value",
  Checkbox: "checked",
  Toggle: "checked",
};

export const componentRegistry: Readonly<Record<ComponentType, ComponentRuntimeAdapter>> = Object.fromEntries(
  componentTypes.map((type) => [type, {
    type,
    defaultBindingProp: defaultBindingProps[type],
    supportsMotion: true as const,
    supportsDataAction: type === "Form" || type === "Button",
  }]),
) as Record<ComponentType, ComponentRuntimeAdapter>;

function firstImageUrl(value: JsonValue): string | undefined {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) {
    for (const item of value) {
      const url = firstImageUrl(item);
      if (url) return url;
    }
    return undefined;
  }
  return typeof value === "object" && value !== null && typeof value.url === "string" ? value.url : undefined;
}

export function bindComponentValue(
  type: ComponentType,
  node: ComponentNode,
  props: JsonObject,
  value: JsonValue,
): JsonObject {
  const targetProp = node.dataBinding?.targetProp ?? componentRegistry[type].defaultBindingProp;
  if (!targetProp) return props;
  if (type === "Image" && targetProp === "src" && Array.isArray(value)) {
    const src = firstImageUrl(value);
    return src ? { ...props, [targetProp]: src } : props;
  }
  if (type === "Image" && targetProp === "src" && typeof value === "object" && value !== null && !Array.isArray(value) && typeof value.url === "string") {
    return { ...props, [targetProp]: value.url };
  }
  return { ...props, [targetProp]: value };
}


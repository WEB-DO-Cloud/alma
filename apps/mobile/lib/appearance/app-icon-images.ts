import type { AppIcon } from "@rakazo/contracts";
import type { ImageSourcePropType } from "react-native";

/** Static requires so the mobile bundle includes every picker image. */
export const APP_ICON_IMAGES: Record<AppIcon, ImageSourcePropType> = {
  default: require("../../assets/app-icons/default.png"),
  sales: require("../../assets/app-icons/sales.png"),
  support: require("../../assets/app-icons/support.png"),
  accounting: require("../../assets/app-icons/accounting.png"),
  legal: require("../../assets/app-icons/legal.png"),
  marketing: require("../../assets/app-icons/marketing.png"),
  hr: require("../../assets/app-icons/hr.png"),
  operations: require("../../assets/app-icons/operations.png"),
  it: require("../../assets/app-icons/it.png"),
  reception: require("../../assets/app-icons/reception.png"),
  executive: require("../../assets/app-icons/executive.png"),
  "real-estate": require("../../assets/app-icons/real-estate.png"),
};

import qcuAdminBuilding from "./assets/qcu-admin-building.jpg";
import qcuBelmonteHall from "./assets/qcu-belmonte-hall.jpg";
import nabExterior from "./assets/map-detail/new-academic-building.jpg";
import bautistaExterior from "./assets/map-detail/bautista-building.jpg";

export type CampusBuilding = {
  id: "nab" | "ic" | "bautista" | "admin";
  short: string;
  name: string;
  mapName?: string;
  buildingType: string;
  summary: string;
  photo: string;
  floors: number[];
  tone: string;
  meta: string;
};

export const campusBuildings: CampusBuilding[] = [
  {
    id: "nab",
    short: "NAB",
    name: "New Academic Building",
    mapName: "New Academic Building",
    buildingType: "Academic & Library",
    summary: "Classrooms, Main Library, Digital Library & Student Services",
    photo: nabExterior,
    floors: [1, 2, 3, 4, 5, 6, 7],
    tone: "yellow",
    meta: "7 floors",
  },
  {
    id: "ic",
    short: "IC",
    name: "Belmonte Hall",
    buildingType: "IT Training & Academic",
    summary: "Belmonte Hall & Korea-Philippines IT Training Center",
    photo: qcuBelmonteHall,
    floors: [1, 2, 3, 4, 5, 6],
    tone: "slate",
    meta: "6 floors",
  },
  {
    id: "bautista",
    short: "BAT",
    name: "Bautista Building",
    mapName: "Bautista Building",
    buildingType: "Laboratories & Auditorium",
    summary: "Computer & Science Labs, Underground Canteen & Auditorium",
    photo: bautistaExterior,
    floors: [0, 1, 2, 3, 4, 5, 6, 7, 8],
    tone: "blue",
    meta: "9 levels",
  },
  {
    id: "admin",
    short: "ADM",
    name: "Administration Building",
    mapName: "Administration Building",
    buildingType: "Administration & Services",
    summary: "Registrar, Faculty Offices & Student Services",
    photo: qcuAdminBuilding,
    floors: [1, 2, 3, 4],
    tone: "slate",
    meta: "4 floors",
  },
];

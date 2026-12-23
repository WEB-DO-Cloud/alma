type DominicanProvince = {
  name: string;
  capital: string;
};

/** 31 provinces plus the Distrito Nacional. */
export const DOMINICAN_PROVINCES: readonly DominicanProvince[] = [
  { name: "Azua", capital: "Azua de Compostela" },
  { name: "Bahoruco", capital: "Neiba" },
  { name: "Barahona", capital: "Santa Cruz de Barahona" },
  { name: "Dajabón", capital: "Dajabón" },
  { name: "Distrito Nacional", capital: "Santo Domingo de Guzmán" },
  { name: "Duarte", capital: "San Francisco de Macorís" },
  { name: "Elías Piña", capital: "Comendador" },
  { name: "El Seibo", capital: "Santa Cruz de El Seibo" },
  { name: "Espaillat", capital: "Moca" },
  { name: "Hato Mayor", capital: "Hato Mayor del Rey" },
  { name: "Hermanas Mirabal", capital: "Salcedo" },
  { name: "Independencia", capital: "Jimaní" },
  { name: "La Altagracia", capital: "Salvaleón de Higüey" },
  { name: "La Romana", capital: "La Romana" },
  { name: "La Vega", capital: "Concepción de La Vega" },
  { name: "María Trinidad Sánchez", capital: "Nagua" },
  { name: "Monseñor Nouel", capital: "Bonao" },
  { name: "Monte Cristi", capital: "San Fernando de Monte Cristi" },
  { name: "Monte Plata", capital: "Monte Plata" },
  { name: "Pedernales", capital: "Pedernales" },
  { name: "Peravia", capital: "Baní" },
  { name: "Puerto Plata", capital: "San Felipe de Puerto Plata" },
  { name: "Samaná", capital: "Santa Bárbara de Samaná" },
  { name: "Sánchez Ramírez", capital: "Cotuí" },
  { name: "San Cristóbal", capital: "San Cristóbal" },
  { name: "San José de Ocoa", capital: "San José de Ocoa" },
  { name: "San Juan", capital: "San Juan de la Maguana" },
  { name: "San Pedro de Macorís", capital: "San Pedro de Macorís" },
  { name: "Santiago", capital: "Santiago de los Caballeros" },
  { name: "Santiago Rodríguez", capital: "San Ignacio de Sabaneta" },
  { name: "Santo Domingo", capital: "Santo Domingo Este" },
  { name: "Valverde", capital: "Santa Cruz de Mao" },
];

type DominicanPlace = {
  name: string;
  province: string;
  kind: "city" | "tourism";
};

const DOMINICAN_HUBS: readonly DominicanPlace[] = [
  { name: "Santo Domingo", province: "Distrito Nacional", kind: "city" },
  { name: "Santiago", province: "Santiago", kind: "city" },
  { name: "Punta Cana", province: "La Altagracia", kind: "tourism" },
  { name: "Bávaro", province: "La Altagracia", kind: "tourism" },
  { name: "Puerto Plata", province: "Puerto Plata", kind: "tourism" },
  { name: "Cabarete", province: "Puerto Plata", kind: "tourism" },
  { name: "Sosúa", province: "Puerto Plata", kind: "tourism" },
  { name: "Las Terrenas", province: "Samaná", kind: "tourism" },
  { name: "Samaná", province: "Samaná", kind: "tourism" },
  { name: "La Romana", province: "La Romana", kind: "tourism" },
  { name: "Jarabacoa", province: "La Vega", kind: "tourism" },
  { name: "Higüey", province: "La Altagracia", kind: "city" },
  { name: "San Pedro de Macorís", province: "San Pedro de Macorís", kind: "city" },
  { name: "La Vega", province: "La Vega", kind: "city" },
  { name: "San Francisco de Macorís", province: "Duarte", kind: "city" },
];

function fold(value: string): string {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
}

export function findDominicanPlace(query: string): {
  provinces: DominicanProvince[];
  hubs: DominicanPlace[];
} {
  const needle = fold(query);
  if (!needle) return { provinces: [...DOMINICAN_PROVINCES], hubs: [...DOMINICAN_HUBS] };
  return {
    provinces: DOMINICAN_PROVINCES.filter(
      (province) => fold(province.name).includes(needle) || fold(province.capital).includes(needle),
    ),
    hubs: DOMINICAN_HUBS.filter(
      (hub) => fold(hub.name).includes(needle) || fold(hub.province).includes(needle),
    ),
  };
}

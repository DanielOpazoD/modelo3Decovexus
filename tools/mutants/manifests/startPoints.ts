import type { MutantManifest } from '../manifest';

/** Poses de inicio de las ventanas de s0028. */
export const startPoints: MutantManifest = {
  module: 'src/app/startPoints.ts',
  mutants: [
    {
      name: 'subcostal-portal-sin-eje-largo',
      origin: 'decisiones 381 y 386',
      breaks: 'La subcostal portal vuelve a la pose que solo enseñaba el codo de la bifurcación, sin la porta en eje largo.',
      from: '    phi: 1.60843,\n    z: -98.4429,\n    yaw: -1.1975,\n    rock: 0.10139,\n    tilt: 0.1257,',
      to: '    phi: 1.6,\n    z: -49.4,\n    yaw: -1.627,\n    rock: 0.295,\n    tilt: 0.255,',
      tests: ['src/validation/s0028Windows.test.ts'],
    },
    {
      name: 'hepatorrenal-con-costillas-y-duodeno',
      origin: 'decisión 383',
      breaks: 'La hepatorrenal vuelve a la pose con dos costillas cruzando el campo, el duodeno junto al riñón y 66 mm de riñón.',
      from: '    phi: 3.31368,\n    z: -107.547,\n    yaw: -0.48515,\n    rock: -0.31897,\n    tilt: -0.16215,',
      to: '    phi: 3.21261,\n    z: -91.3496,\n    yaw: -1.10646,\n    rock: 0.07464,\n    tilt: -0.31037,',
      tests: ['src/validation/s0028Windows.test.ts'],
    },
    {
      name: 'intercostal-sin-union-con-la-cava',
      origin: 'decisión 383',
      breaks: 'La intercostal vuelve a la pose en que la suprahepática derecha y la cava no se unen en el plano.',
      from: '    phi: 3.47509,\n    z: -55.8642,\n    yaw: 0.02767,\n    rock: -0.09365,\n    tilt: 0.06186,',
      to: '    phi: 3.55,\n    z: -100,\n    yaw: -0.838,\n    rock: 0.488,\n    tilt: 0.456,',
      tests: ['src/validation/s0028Windows.test.ts'],
    },
    {
      name: 'intercostal-con-costilla-sobre-la-vena',
      origin: 'decisión 388',
      breaks: 'La intercostal vuelve a la pose en que la costilla central tapa el tramo alto de la suprahepática derecha.',
      from: '    phi: 3.47509,\n    z: -55.8642,\n    yaw: 0.02767,\n    rock: -0.09365,\n    tilt: 0.06186,',
      to: '    phi: 3.475,\n    z: -70,\n    yaw: -0.05,\n    rock: 0.075,\n    tilt: 0.112,',
      tests: ['src/validation/s0028Windows.test.ts'],
    },
    {
      name: 'suprahepatica-subcostal-se-pierde-al-respirar',
      origin: 'decisión 547',
      breaks: 'La subcostal vuelve a la oblicua que solo enseña la suprahepática al final de la espiración.',
      from: '    phi: 1.629,\n    z: -69.4447,\n    yaw: 0.0336,\n    rock: 0.3435,\n    tilt: -0.0597,',
      to: '    phi: 2.18829,\n    z: -80.6185,\n    yaw: 1.28966,\n    rock: 0.35968,\n    tilt: -0.3463,',
      tests: ['src/validation/s0028Windows.test.ts'],
    },
    {
      name: 'subxifoidea-sin-auricula',
      origin: 'decisión 391',
      breaks: 'La subxifoidea vuelve a la pose en que la entrada de la cava queda en el borde del sector y la aurícula fuera.',
      from: '    phi: 1.6117,\n    z: -60.5624,\n    yaw: 0.0093,\n    rock: 0.3913,\n    tilt: -0.0668,',
      to: '    phi: 1.65,\n    z: -65,\n    yaw: -0.037,\n    rock: 0.063,\n    tilt: -0.115,',
      tests: ['src/validation/s0028Windows.test.ts'],
    },
    {
      name: 'cava-cortada-fuera-de-su-centro',
      origin: 'decisión 548',
      breaks:
        'El eje largo de la cava usa el plano de la suprahepática, 6 mm a un lado de su centro: la cava se ve más estrecha de lo que es.',
      from: '    phi: 1.6117,\n    z: -60.5624,\n    yaw: 0.0093,\n    rock: 0.3913,\n    tilt: -0.0668,',
      to: '    phi: 1.6477,\n    z: -69.4756,\n    yaw: 0.0048,\n    rock: 0.3078,\n    tilt: -0.0391,',
      tests: ['src/validation/s0028Windows.test.ts'],
    },
    {
      name: 'intrahepatica-con-grasa-al-borde',
      origin: 'decisión 385',
      breaks: 'La intrahepática vuelve a la pose que corta la grasa junto a la vesícula y pierde la rama anterior de la porta.',
      from: '    phi: 3.16735,\n    z: -64.2629,\n    yaw: -0.165,\n    rock: 0.0482,\n    tilt: 0.26739,',
      to: '    phi: 2.8,\n    z: -65,\n    yaw: -0.996,\n    rock: 0.097,\n    tilt: 0.067,',
      tests: ['src/validation/s0028Windows.test.ts'],
    },
    {
      name: 'corazon-sin-inclinar',
      origin: 'decisión 545',
      breaks: 'La ventana del corazón mira hacia atrás en vez de hacia la cabeza y no ve las cuatro cámaras.',
      from: 'pantalla.\n    phi: 1.57,\n    z: -35,\n    yaw: -1.291,\n    rock: -0.1453,\n    tilt: 0.9356,',
      to: 'pantalla.\n    phi: 1.57,\n    z: -35,\n    yaw: -1.291,\n    rock: -0.1453,\n    tilt: 0.0633,',
      tests: ['src/validation/s0028Heart.test.ts'],
    },
  ],
};

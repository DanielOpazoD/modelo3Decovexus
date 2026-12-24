# Lee la malla promedio (tetraedros, etiqueta de tejido y coordenadas ventriculares) y la guarda en .npz.
import sys, numpy as np, vtk
from vtk.util.numpy_support import vtk_to_numpy
from scipy import ndimage as nd

src, out = sys.argv[1:3]
r = vtk.vtkUnstructuredGridReader()
r.SetFileName(src)
r.ReadAllScalarsOn()
r.ReadAllVectorsOff()
r.Update()
g = r.GetOutput()
P = vtk_to_numpy(g.GetPoints().GetData()).astype(np.float32)
ID = vtk_to_numpy(g.GetCellData().GetArray("ID")).astype(np.int16)
C = vtk_to_numpy(g.GetCells().GetConnectivityArray()).reshape(-1, 4)
pd = g.GetPointData()
names = [pd.GetArrayName(i) for i in range(pd.GetNumberOfArrays())]
print(names)
np.savez(
    out,
    P=P,
    C=C.astype(np.int32),
    ID=ID,
    **{n.replace(".dat", ""): vtk_to_numpy(pd.GetArray(n)).astype(np.float32) for n in names}
)
print(P.shape, C.shape, P.min(0), P.max(0), np.unique(ID))

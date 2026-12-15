# XtalContacts

A small vanilla JS app (no libraries, no build step, no server) that shows the intermolecular interactions of a crystal structure as tables and in 3D:
hydrogen bonds, X–H···π, Y–X···π, π···π, short contacts, rings and their centroids (Cg).

## Getting started

Open `index.html` in a browser (double-click is enough) and load one or more files via the button or drag & drop. Example files are in `examples/`.

Two kinds of input are accepted:

| Input | What happens |
|---|---|
| **CIF** | Rings, Cg, π···π, X–H···π, Y–X···π, short contacts and hydrogen bonds are **computed in the browser** (`js/inter.js`) with the algorithms, criteria and constants of PLATON's `CALC ALL`. |
| **PLATON .lis** | The tables of an existing listing are read as they are (`js/parser.js`). |

The header shows which of the two was used ("computed from CIF" / "read from LIS").

## H-bonds tab (D–H···A like SHELXL HTAB)

For CIF input the **H-bonds** tab lists, for every short H···A contact, D–H, H···A, D···A and ∠D–H···A with s.u. (same error propagation as the rest). Criteria presets:

- **PLATON H-bonds** – H···A ≤ ΣvdW − 0.12 Å, D···A ≤ ΣvdW + 0.5 Å, ∠ ≥ 100°; reproduces PLATON's hydrogen-bond table exactly (✓ column marks its rows).
- **H···A ≤ ΣvdW, ∠ ≥ 120°** – typical criterion for C–H···A contacts in papers.
- **custom** – any change of the limits, acceptor type (D/A atoms or all) or donor type (all, C–H, non-C).

B–H and M–H are not used as donors; hydridic B–H hydrogens count as acceptors (as in PLATON). For LIS input only PLATON's own table is available.

## How close is the CIF calculation to PLATON?

`js/inter.js` (global `InterCalc`) is a JavaScript port of the relevant parts of `platon.f` (V-200626): element tables, bond criterion and disorder rules (PLA068/PLA041), residue and ARU assignment incl. completion of molecules on special positions, ring search (PLA078), least-squares planes (PLA054 with the original Jacobi solver GEN023), planarity test for Cg (PLA095), ring interactions (PLA048), short contacts (PLA068/PLA069/PLA057), hydrogen bonds (PLA089/PLA090), standard uncertainties (PLA049–PLA053, PLA056, GEN158) and PLATON's 1:19 rounding (GEN041).

It was checked against PLATON V-200626 (compiled from source) on the three example structures (P-1 with two molecules and disordered CH₂Cl₂; C2/c with the molecule on a 2-fold axis):

| | result |
|---|---|
| atoms, order, residues, disorder flags, bonds, symmetry operations | identical |
| rings, ring numbering, Cg, ring planes, planarity decision | identical |
| π···π, X–H···π, Y–X···π (selection and all values) | identical within the last printed digit |
| short contacts incl. Intra/inter, `<`/`<<`, angles | identical (1 of 1492 values differs in the last digit) |
| hydrogen bonds incl. Intra, bifurcation columns | identical |
| standard uncertainties in parentheses | identical |

Remaining differences are in the last printed digit only: PLATON computes in single precision (e.g. α = 0.02° instead of exactly 0° for an inversion-related ring pair). Values from the CIF calculation are double precision.

Known limitation: if the atoms of a CIF do not form a connected set (a molecule split across the cell), PLATON adds symmetry copies to connect it. The port does the same, so the molecule is complete and the interactions agree, but the labels and number of these copies (`_a`, `_b` …) can differ from PLATON. PLATON itself flags such CIFs ("Coordinates do not form a Connected Set").

Run the regression test (Node.js):

```
node tests/run-all.js                                   # all examples/*.cif against tests/reference/*.lis
node tests/compare.js file.cif reference.lis --strings  # one structure, incl. exact string comparison
```

## PLATON

PLATON is © A.L. Spek and free for academic, non-profit use. This port follows that licence and is meant for that context; please check with the author before redistributing it more widely. When you use results, cite PLATON:
A.L. Spek, *Acta Cryst.* (2009) D65, 148–155; A.L. Spek, *Acta Cryst.* (2020) E76, 1–11.

## Usage

- **Files:** open or drop several CIF / .lis files at once; each one gets a chip in the header (click to switch, × to close).
- **Layout:** drag the bar between model and tables to resize (double-click resets). The half-circle button switches the theme (system / light / dark).
- **Tables:** click a row to show the interaction; the partner molecule is drawn faded and labelled with an upper-case Roman symmetry code (Cl1B<sup>I</sup>, Cg7<sup>II</sup> …) that is explained in the legend and repeated in the table's Symmetry column. Ctrl/⌘-click or Shift-click selects several rows, "Show all" selects all filtered rows. Click headers to sort.
- **Keyboard:** ↑ / ↓ walk through the current table, Esc clears the selection.
- **Toolbar:** display style (Ball / Stick / Wire / Space), labels, colour scheme, H atoms, all Cg; "More" holds disorder parts, carbon-only colouring, unit cell and auto-zoom; "Look" opens the panel for atom colours and radii, sticks, depth fade and label size. The a / b / c* views, fit and image export float in the top-right corner of the model.
- **Look:** one panel for all display styles. Per element of the loaded structure: colour (shared by all styles) and radius in Å (Ball & stick and Spacefill each have their own radius set; Stick uses the stick radius for all atoms, Wireframe has no spheres). Global: **radius scale** for all radii of the current style – non-destructive, the effective radius is shown next to each Å value, "Apply" writes the scaled values into the Å values and sets the scale back to 1.00×; stick radius (Å); bond colour by atom or uniform; **depth fade** (0–90 %: atoms and bonds further back fade into the background, 0 = off); one **label size** (px) for all labels in the model (atoms, distances, Cg). Colour schemes (default, Jmol/CPK, grayscale) applied as soon as one is chosen; own colours become *Custom* and are kept, so choosing *Custom* again brings them back, Export / Import as `.xtal-style.json` (also by drag & drop), reset per element (↺) or "Reset all". The settings are remembered in the browser and saved with the session.
- **Colour schemes:** *element* (default); *each molecule* – every molecule shown gets its own colour, the molecules of the asymmetric unit as well as each symmetry copy; *sym. copy* – the asymmetric unit keeps element colours and every symmetry-generated molecule gets the colour shown next to its code (I, II …) in the legend and in the table. "Colour carbon atoms only" keeps element colours for heteroatoms.
- **π···π:** ring faces, Cg points, the Cg···Cg line and (dotted) the perpendicular from Cg(J) onto plane I (slippage). "Stacking" limits to Cg···Cg ≤ 4.0 Å and α ≤ 20°.
- **Contacts:** intra/inter, < ΣvdW, << ΣvdW−0.2, hide H···H, hide I↔J duplicates, search (atom, element, class). Clicking an atom in the model sets the search to that atom.
- **Structure:** show/hide residues (e.g. solvent), symmetry operations, notes.
- **Mouse:** drag rotate · Shift/right-drag pan · Ctrl-drag rotate about the view axis · wheel zoom · double-click center. Touch: drag and pinch.

## Compare two structures (compare mode)

With two or more files loaded, **⇄ Compare** in the header opens a small dialog: choose A and B (the lower temperature is suggested as A) and see the check before starting. In compare mode the header bar shows the pair (change or swap A and B there) and **Exit compare**; the chips of A and B are marked, other files are dimmed. The same tabs as in single mode show both structures, with the **same filters** – every criterion, preset or search applies to A and B alike.

- **Check** (traffic light): same space group *and setting* (compared by the symmetry operations, not by the name), similar cell (lengths ≤ 5 %, angles ≤ 5°), ≥ 90 % shared atom labels with the same element, and RMSD ≤ 0.25 Å of the non-H atoms. If B uses another choice of the asymmetric unit or origin, every residue of B is brought onto A by a symmetry operation (plus lattice translations); symmetry codes are then given in the frame of A. A pair that fails can still be opened, but shows the Overview only; other space groups, polymorphs and different compounds are not supported yet.
- **Tabs:** *Overview* (check, crystal data with Δ and Δ %, numbers per kind of interaction and geometry), *H-bonds, X–H···π, Y–X···π, π···π, Contacts* (values of A and B, Δ, Δ/σ = |Δ| / √(σA² + σB²) of the main value, status both / only A / only B), *Cg / Rings* (shift of each ring centroid and tilt of the ring plane between A and B), *Bonds* and *Angles* (geometry within the molecules, values with s.u. as PLATON, filters for bond type or angle centre, residue and H atoms; grey = not bonded in that structure; bond lengths not corrected for libration), *Shifts* (shift of every atom after the superposition) and *Structure*. Bonds, angles, shifts and the ring comparison need two CIF files.
- An interaction that meets the criteria in one structure only is still shown with the value of the other: grey = listed there but misses the criteria, italics = not listed, calculated from the coordinates (no s.u.). Below the filters: All / Significant (≥ 2, 3 or 5σ) / Only A / Only B, and Table / Plot (main value of A against B with the diagonal).
- **Selection** as in single mode: click, Ctrl/⌘-click, Shift-click, Show all, Clear, ↑ / ↓, Esc; click a column header to sort.
- **3D** (toolbar above the model): *Side by side* (default) – A left, B right in two linked views (rotating, zooming or panning one moves both); B is brought into the orientation of A by a rigid least-squares fit on all matching non-H atoms. *Overlay* – B drawn thinner in orange inside A, with the fit RMSD. *Single* – one structure, switch A / B. *Color: atom shift* in the colour dropdown (selectable only in compare mode) colours the atoms by their shift (blue → yellow → red, scale in the legend); leaving compare mode switches back to element colours. Selected rows are shown in both structures; bonds, angles, atoms and rings are highlighted with their values.
- **Export** (same dialog): *Paper table* with a two-row journal header (e.g. D···A over 100 K | 200 K), Δ and footnotes (symmetry codes, Cg rings, values that miss the criteria *, calculated values †); *Report (all tables)* as a comparison report with a header block for both structures and, for print / PDF, figures with both structures side by side; *Image* of both views in one PNG; *CSV* with both values, Δ and Δ/σ.
- **Session:** the compare mode, the pair and its settings are saved and restored.

## Check against PLATON (CIF ↔ LIS)

If a PLATON listing (.lis) of the same data as a loaded CIF is opened – same cell including s.u., same symmetry operations, same atom labels and coordinates – both chips get a 🔗 and a note below the header offers **Check**. The check compares the calculation from the CIF with PLATON's tables: atoms, residues and symmetry operations, element radii, rings and centroids, H-bonds (PLATON's table), X–H···π, Y–X···π, π···π and contacts. Each section gets a traffic light – green: identical; yellow: last digit only, another Cg number or symmetry code for the same interaction, a case exactly at a criterion limit (e.g. H···A = ΣvdW − 0.12 Å, d − ΣvdW = −0.20 Å) or other element data of the PLATON version; red: other values, rows missing on one side or another classification – and a click opens the list of differences. The PLATON version of the listing is shown. The listing is a reference only: nothing of it is taken over into the tables. The 🔗 on a chip opens the check again.

## Export

"Export" (header), "Table…" (above the table) and the camera button open the export dialog. Rows are the selected rows of a table, or – if none are selected – all rows that pass the filters, in table order.

| Export | Content |
|---|---|
| **Paper table** | Journal-style table (D–H···A, D–H, H···A, D···A, ∠ for H-bonds; matching columns for X–H···π, Y–X···π, π···π, contacts, Cg). Symmetry codes are numbered I, II, III … in table order (or as in the viewer) with the footnote "Symmetry codes: (I) 1–x, 2–y, 1–z; …", ring footnotes "Cg2 is the centroid of the C1–…–C6 ring", editable caption, optional removal of s.u. Output: **Copy for Word** (formatted table on the clipboard for Word / LibreOffice / Google Docs), **Markdown** (copy or .md), **Print / PDF** (A4 page via the print dialog, optionally with the current view as figure). |
| **Report (all tables)** | choose "Report (all tables)" under *Table*: all ticked tables one after another, numbered Table 1, 2 … (captions editable). Rows per table: its selected rows, or all rows that pass its filters if none are selected there. Each table has its own symmetry codes and footnotes. Optional header block (compound, formula, space group, cell, T, R, source). Figures for **Print / PDF**: one per table (its rows in the model, current orientation, with symmetry legend) and/or the current view. Copy for Word and Markdown contain header and tables. |
| **CIF loop** | `_geom_hbond_*` loop (H-bonds) or `_geom_contact_*` loop (contacts) with s.u. and site-symmetry codes `n_klm` in the operator numbering of the CIF itself. CIF input only. |
| **Image** | PNG of the current view at 1–4× resolution, optionally with transparent background and with/without the symmetry legend; download or copy to the clipboard. |
| **CSV** | all table columns, `;` `,` or tab separated, UTF-8 with BOM. |

**Save session** stores everything in one `.xtal.json` file: the loaded files themselves, the current file and tab, filters, sorting, selection, display options, the atom style and the view. Open that file again (button or drag & drop) to continue exactly there; the interactions are recalculated from the stored CIF on loading.

## Files

```
index.html
css/style.css
js/cif.js        – CIF reader
js/inter.js      – interaction calculation from CIF (port of the PLATON algorithms)
js/parser.js     – PLATON .lis reader (LIS -> model)
js/viewer.js     – canvas 3D viewer
js/app.js        – files, tables, filters, selection, scene, session
js/export.js     – export dialog (paper table, CIF loop, image, CSV)
js/compare-core.js – comparison of two structures: check, RMSD, matching, values
js/lischeck-core.js – CIF ↔ LIS check: matching and comparison of all tables
js/lischeck.js   – CIF ↔ LIS check: note, 🔗, dialog
js/compare.js    – Compare tab (overview, tables, model, export)
js/atomstyle.js  – atom style panel (element colours and radii, scale, bonds, label size)
examples/        – sjg2_24, sjg3_24, sjg5_24 (.cif and .lis)
tests/           – compare.js, run-all.js, reference/*.lis (PLATON V-200626)
```

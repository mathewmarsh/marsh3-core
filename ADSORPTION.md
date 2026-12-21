# Research experiment: conservative surface adsorption

Status: proposed, independent reference test of the C0.1 physical accounting contract. Not a C0.2 topology replacement, new gameplay feature, or atomistic solver.

The interface must have its own area and site inventory, in contrast to bulk control volumes. This model tracks one adsorbate species in a well-mixed, closed bulk reservoir and the occupied monolayer on a mobile support.

| Quantity | Model units and ownership |
|---|---|
| Free adsorbate | kg, included in bulk conserved mass |
| Bound adsorbate | kg, included in support conserved mass |
| Surface capacity | kg, physical interface area times capacity per area (kg/m²) |
| Momentum | kg·m/s, transferred with a donor parcel |
| Binding energy | J, distinct signed interface term, -h times bound mass |
| Support thermal/mechanical energy | J, part of the support's conserved vector |

The isothermal-style Langmuir rate closure uses fixed effective coefficients (not coupled to temperature): dm_bound/dt = ka*(m_free/V)*(m_capacity-m_bound) - kd*m_bound. Here ka is m³/(kg·s), kd is 1/s, V is m³, and h is J/kg. One bounded backward-Euler solve updates the occupied mass. The calculated mass packet transfers donor momentum and energy in proportion to donor mass, and the binding-energy change is balanced with an equal/opposite support energy change. All candidate states are checked before commit. Desorption that would consume unavailable energy is rejected rather than silently creating heat.

The donor-parcel approximation is not species-resolved chemical enthalpy or molecular collision mechanics. Rate coefficients are deliberately synthetic, not calibrated for any specific adsorbent or pollutant. The model has no solvent transport, electrostatics, competitive adsorption, dissociation, multilayer adsorption, temperature-dependent rates, chemical thermodynamic closure, or actual geometric surface meshing. It cannot yet be connected directly to the ideal-gas AMR transport, which has no multicomponent conserved species fluxes. The split-patch benchmark tests area scaling under homogeneous conditions only. It is not an implementation of AMR surface remapping.

## Validation

Run npm test. The original 28 conservation checks are unchanged. Twelve additional checks cover reversible transfer, signed binding energy, finite capacity, species depletion, Langmuir equilibrium, desorption heat, rollback on insufficient energy, vector momentum, area subdivision, time-step convergence and input bounds including empty/pure-species bulk. The illustrative closed batch reaches coverage 0.649218941; normalized inventory residuals are approximately 5.33e-16 (mass), zero (linear momentum components), and 1.14e-16 (energy) under the explicit test scales. These numbers demonstrate accounting and the tested kinetic closure, not real-world prediction.

## Future interface architecture

Retain C0.2 sparse block-neighbor priorities. When adding physical interfaces, assign each surface patch a stable owner and physical area independent of resolution or render triangles. Preserve site counts, adsorbate inventory and binding energy under refinement; avoid summing parent and child owners. Separate surface transport and reaction-rate closure from bulk transport, and couple using synchronized integrated species, momentum and energy flux. A true electrochemical extension must account for charge, counterions, electroneutrality constraints, potential energy and reaction stoichiometry; chemical atoms must be conserved per reaction. Revisit temperature-dependent adsorption/desorption, heat capacities, partial molar enthalpies and thermodynamic consistency before claiming physical fidelity.

## References

- IUPAC Gold Book, adsorption, DOI 10.1351/goldbook.A00155. https://goldbook.iupac.org/terms/view/A00155
- IUPAC Gold Book, surface excess concentration, DOI 10.1351/goldbook.S06172. https://goldbook.iupac.org/terms/view/S06172
- NPTEL Surface Chemistry, Langmuir adsorption model. https://archive.nptel.ac.in/content/storage2/courses/122101001/Slide/lect36/36_8.htm

## Integrated boundary reference

[INTERFACES.md](INTERFACES.md) describes the separate world-integrated fixed-wall model added in C0.1-I1. It uses the same bounded rate solver but assumes a pure adsorbable gas, with the bound layer and substrate explicitly owned by the interface registry. The batch closure documented above remains an independent test rather than a general multicomponent transport implementation.

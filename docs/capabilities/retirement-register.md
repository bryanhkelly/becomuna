# Capability retirement register

| Capability                                   | Disposition | Rationale                                                                                                                 |
| -------------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------- |
| Sections as roster or instructional entities | Retired     | Native Classes are the canonical instructional construct. Document content sections remain ordinary content organization. |
| Class Versions                               | Retired     | Do not invent a parallel lifecycle or version identity.                                                                   |
| Separate noncredit enrollment                | Retired     | Noncredit participation uses the accepted enrollment model and may still receive scores or grades.                        |
| Separate noncredit gradebook                 | Retired     | Grading follows the canonical assessment/evaluation and release model.                                                    |
| Legacy compatibility API                     | Retired     | This is a greenfield rebuild with no legacy transport compatibility layer.                                                |
| Direct browser database access               | Retired     | The canonical HTTP API and generated SDK are the only application mutation boundary.                                      |
| QA-only identity or endpoint bypass          | Retired     | Tests use ordinary authorization with isolated fixtures and real negative cases.                                          |

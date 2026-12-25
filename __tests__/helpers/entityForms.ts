/** Save an entity the way its form does: read it, let the author edit what was read, write it back. */

import { Parser, type Literal, type Quad } from "n3";
import { extractIndividualDetail, extractPropertyDetail } from "@/lib/ontology/entityDetailExtractors";
import { updateClassInTurtle, type TurtleClassUpdateData } from "@/lib/ontology/turtleClassUpdater";
import { updateIndividualInTurtle } from "@/lib/ontology/turtleIndividualUpdater";
import { updatePropertyInTurtle } from "@/lib/ontology/turtlePropertyUpdater";

const RDF = "http://www.w3.org/1999/02/22-rdf-syntax-ns#";
const RDFS = "http://www.w3.org/2000/01/rdf-schema#";
const OWL = "http://www.w3.org/2002/07/owl#";

/**
 * What the class detail endpoint reports: named parents, and for every value
 * its text and a language, `en` when it has none.
 */
export function classDetail(source: string, iri: string): TurtleClassUpdateData {
  const about = new Parser({ baseIRI: "http://document.test/file.ttl" }).parse(source)
    .filter(({ subject, object }) => subject.termType === "NamedNode" && subject.value === iri && object.termType !== "BlankNode");
  const under = (predicate: string) => about.filter((quad) => quad.predicate.value === predicate);
  const named = (predicate: string) => under(predicate).filter(({ object }) => object.termType === "NamedNode").map(({ object }) => object.value);
  const reported = ({ object }: Quad) => ({ value: object.value, lang: (object as Literal).language || "en" });
  const ownFields = [
    RDF + "type", RDFS + "label", RDFS + "comment", RDFS + "subClassOf",
    OWL + "deprecated", OWL + "equivalentClass", OWL + "disjointWith",
  ];
  const others = new Set(about.map(({ predicate }) => predicate.value).filter((predicate) => !ownFields.includes(predicate)));
  return {
    labels: under(RDFS + "label").map(reported),
    comments: under(RDFS + "comment").map(reported),
    parent_iris: named(RDFS + "subClassOf"),
    equivalent_iris: named(OWL + "equivalentClass"),
    disjoint_iris: named(OWL + "disjointWith"),
    deprecated: under(OWL + "deprecated").some(({ object }) => object.value === "true" || object.value === "1"),
    annotations: [...others].map((property_iri) => ({ property_iri, values: under(property_iri).map(reported) })),
  };
}

export type FormKind = "class" | "property" | "individual";

/** The fields every form has, which is all a shared test may edit. */
interface SharedFields {
  labels: { value: string; lang: string }[];
  comments: { value: string; lang: string }[];
}

export function saveForm(kind: FormKind, source: string, iri: string, edit: (fields: SharedFields) => void = () => {}): string {
  if (kind === "class") {
    const detail = classDetail(source, iri);
    edit(detail);
    return updateClassInTurtle(source, iri, detail);
  }
  if (kind === "property") {
    const detail = extractPropertyDetail(source, iri)!;
    edit(detail);
    return updatePropertyInTurtle(source, iri, detail);
  }
  const detail = extractIndividualDetail(source, iri)!;
  edit(detail);
  return updateIndividualInTurtle(source, iri, detail);
}

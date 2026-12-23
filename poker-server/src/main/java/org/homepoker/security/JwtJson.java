package org.homepoker.security;

import io.jsonwebtoken.io.AbstractDeserializer;
import io.jsonwebtoken.io.AbstractSerializer;
import io.jsonwebtoken.io.Deserializer;
import io.jsonwebtoken.io.Serializer;
import tools.jackson.core.StreamReadFeature;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

import java.io.OutputStream;
import java.io.Reader;
import java.util.Map;

/**
 * Reads and writes the JSON inside a JWT with Jackson 3.
 * <p>
 * JJWT has no Jackson 3 module, and its own {@code jjwt-jackson} would be the only thing keeping Jackson 2 on the
 * classpath. JJWT finds its JSON support through the service loader, so with no module present the serializer and
 * deserializer here must be given to every builder and parser.
 */
final class JwtJson {

  /** A claim name that appears twice is rejected, as {@code jjwt-jackson} does, so no two readers can disagree on it. */
  private static final JsonMapper MAPPER = JsonMapper.builder()
      .enable(StreamReadFeature.STRICT_DUPLICATE_DETECTION)
      .build();

  private static final TypeReference<Map<String, ?>> MAP = new TypeReference<>() {
  };

  static final Serializer<Map<String, ?>> SERIALIZER = new AbstractSerializer<>() {
    @Override
    protected void doSerialize(Map<String, ?> map, OutputStream out) {
      MAPPER.writeValue(out, map);
    }
  };

  static final Deserializer<Map<String, ?>> DESERIALIZER = new AbstractDeserializer<>() {
    @Override
    protected Map<String, ?> doDeserialize(Reader reader) {
      return MAPPER.readValue(reader, MAP);
    }
  };

  private JwtJson() {
  }
}

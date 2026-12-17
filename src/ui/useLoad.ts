import { useCallback, useEffect, useState } from 'react';

// 화면이 처음 보일 때 한 번 불러오고, reload() 로 다시 불러온다.
// 다른 대상을 불러오려면 컴포넌트에 key 를 주어 새로 만든다.
export function useLoad<T>(load: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [failed, setFailed] = useState(false);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let alive = true;
    setFailed(false);
    load()
      .then((d) => alive && setData(d))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
    // load 는 렌더마다 새로 만들어지므로 version 이 바뀔 때만 다시 부른다
  }, [version]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);
  return { data, setData, failed, reload };
}

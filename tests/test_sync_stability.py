import pathlib,sys,unittest
from unittest.mock import patch
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]/'sync'))
import sync_v2 as m
import metadata_seed as seeds

class SyncStabilityTests(unittest.TestCase):
    def run_main(self,api,argv,err=None):
        with patch.object(sys,'argv',['sync_v2.py',*argv]),patch.object(m.base,'env',return_value='https://example.test'),patch.object(m.base,'api',side_effect=api) as requests,patch.object(seeds,'enrich_priority',side_effect=err) as enrich,patch.object(m,'publish_balanced') as publish:
            m.main()
            return requests,enrich,publish

    def test_reviewed_sources_that_gain_files_return_to_import(self):
        from types import SimpleNamespace
        from unittest.mock import Mock
        films=Mock()
        films.find.return_value=[{"_id":"75961a0440","t":"Interstellar","y":2014,"n":161}]
        db={"films":films}
        sid="d0e73f5dc1"
        source={"t":"Interstellar","y":None,"n":7}
        self.assertEqual(m.reviewed_hidden([db],[(sid,source)]),{sid})
        self.assertEqual(m.reviewed_hidden([db],[(sid,{**source,"n":27})]),set())
        self.assertEqual(m.reviewed_hidden([db],[(sid,{**source,"locked":True})]),set())

    def test_exhausted_window_skips_source_and_provider(self):
        def api(path):
            if path=='health':return {'movieTitleOnly':True,'budgetStatus':True}
            if path=='sync/budget':return {'bulkRemaining':0}
            raise AssertionError(path)
        req,enrich,publish=self.run_main(api,['--movies','10','--series','10','--enrich','100','--movie-title-first'])
        self.assertEqual([c.args[0] for c in req.call_args_list],['health','sync/budget'])
        enrich.assert_not_called();publish.assert_not_called()

    def test_small_window_skips_metadata_but_not_catalogue(self):
        def api(path):
            if path=='health':return {'budgetStatus':True}
            if path=='sync/budget':return {'bulkRemaining':119}
            raise AssertionError(path)
        _,enrich,publish=self.run_main(api,['--movies','10','--series','10','--enrich','100'])
        enrich.assert_not_called();publish.assert_called_once_with(10,10,0,False,False)

    def test_provider_failure_does_not_block_scheduled_import(self):
        _,enrich,publish=self.run_main(lambda p:{},['--movies','10','--series','10','--enrich','100'],m.base.TMDBRequestError('HTTP 503'))
        enrich.assert_called_once();publish.assert_called_once()

    def test_metadata_only_provider_failure_is_visible(self):
        with self.assertRaises(m.base.TMDBRequestError):
            self.run_main(lambda p:{},['--movies','0','--series','0','--enrich','100'],m.base.TMDBRequestError('HTTP 503'))

    def test_catalogue_error_is_not_misclassified_as_provider_outage(self):
        with self.assertRaisesRegex(RuntimeError,'HTTP 503'):
            self.run_main(lambda p:{},['--movies','10','--series','10','--enrich','100'],RuntimeError('HTTP 503'))

    def test_tmdb_request_error_is_typed(self):
        with patch.object(m.base,'env',return_value='fake'),patch.object(m.base,'request',side_effect=RuntimeError('Network failure')):
            with self.assertRaises(m.base.TMDBRequestError):m.base.tmdb('configuration')

